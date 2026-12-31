#!/usr/bin/env node
/**
 * Fetches GitHub issues for coding agents and pollers while enforcing the
 * prompt-injection and pickup guards in docs/issue-workflow.md.
 *
 * Usage:
 *   node tools/fetch-ready-issue.mjs --list [--repo owner/name]
 *   node tools/fetch-ready-issue.mjs <issue-number> [--repo owner/name]
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
export const BLOCKED_LABELS       = new Set(['epic', 'in-progress', 'blocked']);

const REPO_PATTERN     = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const POSITIVE_INT     = /^[1-9]\d*$/;
const DEPENDS_ON_LINE  = /^\s*(?:[-*]\s*)?(?:\*\*)?Depends on:(?:\*\*)?\s*(.+)$/i;
const ISSUE_REF        = /#([1-9]\d*)/g;

/** Returns true when a GitHub author_association belongs to a trusted maintainer. */
export function isTrustedAssociation(association) {
  return typeof association === 'string' && TRUSTED_ASSOCIATIONS.has(association);
}

function getLabelNames(issue) {
  const labels = Array.isArray(issue?.labels) ? issue.labels : [];
  return labels
    .map((label) => (typeof label === 'string' ? label : label?.name))
    .filter((name) => typeof name === 'string');
}

/** Extracts unique positive integer issue numbers from `Depends on:` lines. */
export function parseDependsOn(body) {
  if (typeof body !== 'string' || body.length === 0) {
    return [];
  }

  const seen = new Set();
  for (const line of body.split(/\r?\n/)) {
    const match = line.match(DEPENDS_ON_LINE);
    if (!match) {
      continue;
    }

    for (const ref of match[1].matchAll(ISSUE_REF)) {
      seen.add(Number.parseInt(ref[1], 10));
    }
  }

  return [...seen];
}

/** Drops comments authored outside TRUSTED_ASSOCIATIONS before LLM consumption. */
export function filterTrustedComments(comments) {
  const list         = Array.isArray(comments) ? comments : [];
  const trusted      = [];
  let   droppedCount = 0;

  for (const comment of list) {
    if (!isTrustedAssociation(comment?.author_association)) {
      droppedCount += 1;
      continue;
    }

    trusted.push({
      id:                 comment.id,
      author:             comment.user?.login ?? null,
      author_association: comment.author_association,
      created_at:         comment.created_at ?? null,
      updated_at:         comment.updated_at ?? null,
      body:               typeof comment.body === 'string' ? comment.body : '',
    });
  }

  return { comments: trusted, droppedCount };
}

/** Validates an issue against state, author, label, and dependency pickup rules. */
export function validateIssueForPickup(issue, dependencies = []) {
  const reasons = [];
  const labels  = getLabelNames(issue);

  if (issue?.state !== 'open') reasons.push(`Issue state is '${issue?.state ?? 'unknown'}', expected 'open'.`);
  if (issue?.pull_request) reasons.push('Item is a pull request, not an issue.');
  if (!isTrustedAssociation(issue?.author_association)) {
    reasons.push(`Untrusted author_association '${issue?.author_association ?? 'unknown'}'.`);
  }
  if (!labels.includes('ready')) reasons.push("Missing required 'ready' label.");
  for (const label of labels) {
    if (BLOCKED_LABELS.has(label)) reasons.push(`Blocked by disallowed label '${label}'.`);
  }
  for (const dep of dependencies) {
    if (dep?.state !== 'closed') {
      reasons.push(`Dependency #${dep.number} is not closed (state: '${dep?.state ?? 'unknown'}').`);
    }
  }
  return { eligible: reasons.length === 0, reasons };
}

/**
 * Produces a safe JSON payload for LLM agents.
 * Ineligible issues omit title, body, and comments so untrusted text is never emitted.
 */
export function sanitizeIssuePayload(issue, comments = [], dependencies = []) {
  const check = validateIssueForPickup(issue, dependencies);
  if (!check.eligible) {
    return { eligible: false, number: issue?.number ?? null, reasons: check.reasons };
  }

  const filtered = filterTrustedComments(comments);
  return {
    eligible:                   true,
    number:                     issue.number,
    title:                      issue.title,
    url:                        issue.html_url ?? null,
    author:                     issue.user?.login ?? null,
    author_association:         issue.author_association,
    locked:                     Boolean(issue.locked),
    labels:                     getLabelNames(issue),
    body:                       typeof issue.body === 'string' ? issue.body : '',
    dependencies:               dependencies.map((dep) => ({ number: dep.number, state: dep.state })),
    comments:                   filtered.comments,
    dropped_untrusted_comments: filtered.droppedCount,
  };
}

/** Filters an open-issue list down to trusted, non-blocked `ready` candidates. */
export function filterReadyIssueList(issues) {
  const list                  = Array.isArray(issues) ? issues : [];
  const eligible              = [];
  let   skippedUntrustedCount = 0;

  for (const issue of list) {
    if (issue?.pull_request || issue?.state !== 'open') continue;
    if (!isTrustedAssociation(issue?.author_association)) {
      skippedUntrustedCount += 1;
      continue;
    }
    const labels = getLabelNames(issue);
    if (!labels.includes('ready') || labels.some((label) => BLOCKED_LABELS.has(label))) continue;

    eligible.push({
      number:             issue.number,
      title:              issue.title,
      url:                issue.html_url ?? null,
      author:             issue.user?.login ?? null,
      author_association: issue.author_association,
      locked:             Boolean(issue.locked),
      labels,
    });
  }
  return { issues: eligible, skipped_untrusted_count: skippedUntrustedCount };
}

/** Parses and strictly validates CLI arguments before calling `gh`. */
export function parseCliArgs(argv) {
  let mode   = null;
  let number = null;
  let repo   = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--list') {
      if (mode !== null) throw new Error('Cannot combine --list with an issue number or duplicate --list.');
      mode = 'list';
      continue;
    }
    if (arg === '--repo' || arg.startsWith('--repo=')) {
      const value = arg === '--repo' ? argv[++i] : arg.slice('--repo='.length);
      if (!value || !REPO_PATTERN.test(value)) {
        throw new Error(`Invalid --repo value '${value ?? ''}'. Expected owner/name.`);
      }
      repo = value;
      continue;
    }
    if (arg.startsWith('-')) throw new Error(`Unknown option '${arg}'.`);
    if (mode !== null) throw new Error('Provide either --list or a single issue number.');
    if (!POSITIVE_INT.test(arg)) throw new Error(`Invalid issue number '${arg}'. Expected a positive integer.`);
    mode   = 'single';
    number = Number.parseInt(arg, 10);
  }
  if (mode === null) throw new Error('Expected either --list or <issue-number>.');
  return { help: false, mode, number, repo };
}

function runGhJson(args) {
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));
}

function resolveRepo(explicitRepo) {
  if (explicitRepo) return explicitRepo;
  const stdout = execFileSync(
    'gh',
    ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'],
    { encoding: 'utf8' },
  ).trim();
  if (!REPO_PATTERN.test(stdout)) {
    throw new Error(`Could not resolve repository name (got '${stdout}'). Pass --repo owner/name.`);
  }
  return stdout;
}

function fetchDependencies(repo, issue) {
  const byNumber = new Map();
  // Combine native GitHub Blocked-by links with plain-text `Depends on:` references.
  try {
    const blockedBy = runGhJson(['api', `repos/${repo}/issues/${issue.number}/dependencies/blocked_by`]);
    if (Array.isArray(blockedBy)) {
      for (const dep of blockedBy) {
        if (Number.isInteger(dep?.number)) byNumber.set(dep.number, { number: dep.number, state: dep.state ?? 'unknown' });
      }
    }
  } catch {
    // Endpoint may be unavailable on older GH API versions; body references still apply.
  }

  for (const depNumber of parseDependsOn(issue.body)) {
    if (byNumber.has(depNumber)) continue;
    try {
      const depIssue = runGhJson(['api', `repos/${repo}/issues/${depNumber}`]);
      byNumber.set(depNumber, { number: depNumber, state: depIssue?.state ?? 'unknown' });
    } catch {
      // Fail closed if a declared dependency cannot be verified.
      byNumber.set(depNumber, { number: depNumber, state: 'unknown' });
    }
  }
  return [...byNumber.values()];
}

function fetchSingleIssue(repo, number) {
  const issue = runGhJson(['api', `repos/${repo}/issues/${number}`]);
  // Short-circuit untrusted authors before fetching comments or dependencies.
  if (!isTrustedAssociation(issue?.author_association)) return sanitizeIssuePayload(issue, [], []);

  const commentPages = runGhJson(['api', '--paginate', '--slurp', `repos/${repo}/issues/${number}/comments`]);
  const comments     = Array.isArray(commentPages) ? commentPages.flat() : [];
  return sanitizeIssuePayload(issue, comments, fetchDependencies(repo, issue));
}

function fetchReadyList(repo) {
  const pages = runGhJson(['api', '--paginate', '--slurp', `repos/${repo}/issues?state=open&labels=ready&per_page=100`]);
  return filterReadyIssueList(Array.isArray(pages) ? pages.flat() : []);
}

function printUsage() {
  process.stdout.write([
    'Usage:',
    '  node tools/fetch-ready-issue.mjs --list [--repo owner/name]',
    '  node tools/fetch-ready-issue.mjs <issue-number> [--repo owner/name]',
    '',
    'Filters GitHub issues and comments to OWNER, MEMBER, and COLLABORATOR only.',
  ].join('\n') + '\n');
}

function main() {
  let options;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`Error: ${error.message}\n`);
    process.exit(1);
  }
  if (options.help) return printUsage();

  try {
    const repo   = resolveRepo(options.repo);
    const result = options.mode === 'list' ? fetchReadyList(repo) : fetchSingleIssue(repo, options.number);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (options.mode === 'single' && !result.eligible) process.exit(2);
  } catch (error) {
    process.stderr.write(`Error: ${error.message}\n`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
