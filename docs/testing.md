# Test-driven development

Test-driven development (TDD) means using a failing test to guide one change in behavior at a time. Start once the requester approves the implementation plan.

1. Write one test for an agreed example. For a bug, reproduce the reported behavior and assert the expected result.
2. Run that test before changing the application. Check that the failure shows the missing behavior. If the database is unavailable, fix the setup and rerun. If the test already passes, check whether the behavior already works or the test misses the case.
3. Make the smallest application change that satisfies the example. Run the same test again and confirm it passes.
4. Clean up the code while keeping the test passing. Repeat for the next example. Before review, run the affected suite and the checks in the [development rules](development.md).

## Test readability standard

The project-wide test readability standard applies to new and changed tests. Leave untouched tests alone. It aligns with the plain-English comment rule in the [development rules](development.md).

- Test names are plain English and describe the behavior and the expected result.
- Add a short plain-English why comment where useful for the purpose of the test, a non-obvious setup, a business rule, an edge case, or an assertion.
- Do not narrate obvious syntax line by line.

## Example from account registration

Suppose the rule is “An expired verification link leaves the account unverified.” The actual test name is `rejects a token at or after its expiry without consuming it` (in [test/verify-email.spec.ts](../test/verify-email.spec.ts)). Create a synthetic account with an expired link, try to confirm it, then read the account again. Assert that the account is still unverified. The why comment in that test is: `// The rejected confirmation must leave the registered user unverified.` Checking the stored result catches a bug even if the page displays an error.

## Running the tests

For the standard local stack and `.env` setup, see the [README.md](../README.md) and [docs/local-database.md](local-database.md). From the repository root, run a single named test with the first command below (replace the quoted text with the test title). Use the second command for the registration suite and the third for all tests.

```sh
npm test -- test/registration.spec.ts -g 'your test title'
npm test -- test/registration.spec.ts
npm test
```

In the pull request, record the observed failure, the command used to rerun the test, and the passing result. For a documentation-only change, check the affected links and instructions.

## Continuous integration

GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs on pull requests targeting `main` and pushes to `main` using the Node.js version pinned in [`.nvmrc`](../.nvmrc) (Node 26): `changes` skips `static` and `test` on documentation-only pull requests (`docs/**` and `*.md`); `static` validates `prisma/schema.prisma`, generates the Prisma client, and runs `npm run lint`, `npm run typecheck`, `npm run build`, and `node dist/openapi/generate.js --check` without Docker containers; `test` applies Prisma migrations, checks for schema/migration drift (`prisma migrate diff`), and runs `npm test` against ephemeral `postgres:17-alpine` and `axllent/mailpit` service containers; and `security` always scans git history with Gitleaks and blocks tracked `.env` or legacy InterBase database/export files. Weekly dependency updates are configured in [`.github/dependabot.yml`](../.github/dependabot.yml).
