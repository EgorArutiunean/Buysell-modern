# Development rules

- Keep NestJS controllers focused on HTTP requests and responses. Enforce permissions on the server and put business rules in services. React handles input and display.
- For HTTP DTOs, Swagger UI, request/response examples, and `openapi/openapi.json` generation, follow the [OpenAPI and Swagger guide](openapi.md).
- Write clear, plain-English comments that explain **why**: add a short purpose summary on exported controllers, services, and helpers, and inline comments for business rules, security invariants, and non-obvious edge cases. Avoid narrating obvious syntax line by line.
- Use exact decimals for money. Keep related stock, payment, and audit writes in one database transaction when they must succeed together.
- Commit a migration for each database schema change. Use synthetic data for development and tests. Keep credentials, production backups, and legacy database files out of Git.

Run the relevant lint, type, and test checks before merging. Test migrations, stock and accounting behavior, and concurrent updates against PostgreSQL where applicable.

## Plan before implementation

Before writing tests or application code, show the requester a plan. Describe the current and expected behavior with one concrete example. List the steps, files likely to change, dependencies, first test, and checks. Wait for approval to start implementation. If the scope or a business rule changes, agree on the change before continuing.

For features and bug fixes, follow the [test-driven development guide](testing.md).

## File, function and pull request sizes

| Scope | Aim for | Maximum |
| --- | ---: | ---: |
| Source file | 300 lines or fewer | 500 lines |
| Function or method | 30 lines or fewer | 80 lines |
| Pull request | 300 changed lines or fewer | 750 changed lines |

Count additions and deletions together across the final pull request diff. Replacing one line counts as two changes. Keep each pull request focused on one change.

Exclude the following from all three limits.

- README files, all Markdown (`.md`) and plain text (`.txt`) files, and other prose documentation.
- Generated code, including generated TypeScript API clients and database migrations.
- Generated OpenAPI specifications and dependency lock files.
- Large test fixtures and static datasets.

Handwritten tests and migrations count. Source code, scripts and configuration still count even though they are stored as text.

For example, a pull request that adds 500 lines of code, deletes 250 lines of code and updates 600 lines of Markdown counts as 750 changed lines. It meets the limit.

## Commits and pull requests

Start commit subjects and pull request titles with a verb. Name the change in plain language, for example `Prevent duplicate barcodes on product units`. A commit describes one step. The PR title describes the complete change.

Use the [commit message template](../.gitmessage) when writing commits in an editor. Enable it once per clone from the repository root with `git config --local commit.template .gitmessage`.

Use the [pull request template](../.github/pull_request_template.md) for every PR. Explain why the change is needed, what changed and how you checked it. Link a related issue when one exists.

For GitHub issue labels, parent/sub-issue tracking, dependencies, and branch bases, follow the [issue and branch workflow](issue-workflow.md).

Keep the description technical and easy to scan. Open with one or two sentences, then show how the change works. Prefer a [Mermaid diagram](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams) over a list of steps for workflows, dependencies or data flow. For visible interface changes, include a screenshot with descriptive alt text. Use both when they show different things. Omit the visual when it adds no information.

Use the remaining text for details reviewers cannot see in the visual, such as migration risks or setup steps. Finish with the checks you ran and their results. The changed-line limit applies to the diff. There is no fixed word count for the description.

- Apply a label that describes the change, such as `documentation` or `bug`. Add relevant area labels when available.
- Assign the person responsible for follow-up, usually the author.
- Select the other developer in the Reviewers field when opening a PR, including a draft. GitHub automatically requests code owner reviews when a PR is ready for review.
- Leave Project and Milestone empty unless the work belongs to an active project or planned release.

## Trail Code

[Trail Code](https://github.com/trailhq/Trail-Code) was previously called Graft. With the `graft` CLI installed, run `graft build` from the repository root to create the local code map in `graft/`. Each clone builds its own map. Git ignores the generated files.

Use `graft callers Database` to find where the legacy reader opens a database, or `graft ask "where is the database opened?" --source` to explore the code. Run `graft check` to verify the map. Read requirements directly in `docs/` because the code map does not cover them.
