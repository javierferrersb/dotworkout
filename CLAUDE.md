# Dot Workout

Tools that build Apple `.workout` files: an MCP server, a browser app and the TypeScript libraries under them. `CONTRIBUTING.md` has the package layout, the releases and the format rules. `packages/pwa/README.md` describes the app. Read the one that fits the task.

This repo is public. Write nothing private in code, docs, commits or pull requests.

## Commands

```bash
npm run dev      # run the app
npm run build    # build the libraries
npm test         # build, then test the libraries and the app's logic
npm run verify   # everything before a push: lint, format, generated code, tests, types and the app build
npm run dev:http --workspace @dotworkout/mcp  # run the MCP server locally
```

Run `npm run verify` before every push. It also makes the generated code again. After a change in `proto/`, `constraints/` or the skills, commit that result too, because CI fails if it is out of date. `npm run format` fixes the format.

On Windows, `format:check` can report every file because of CRLF line endings. `npx prettier --check --end-of-line auto .` shows only the real problems.

## Rules

- Work on a branch and open a pull request. A push to `main` deploys the MCP server and the app, so never push there directly.
- Limits on goals, targets and activities belong in `constraints/compatibility.json` and `packages/domain`, never only in the app.
- Never guess at the file format. A new fact needs an exported `.workout` file in `testdata/`.
- Every text in the app exists in English and Spanish (`packages/pwa/src/i18n/messages.ts`).
- Add a test with each change in behavior.

## The app

- **Computer:** everything works from the keyboard, in order, with no mouse. Scan to phone is the main action.
- **Phone:** Download is the main action, and Scan to phone is not shown.
- Few words. Remove a hint or a description if the screen is clear without it.
- Show only what the chosen activity supports.
- Use plain units that athletes use, such as pace in min/km, not m/s.
- Text must not overflow in dialogs, in either language. Dialogs open at the top.

## Docs

Short and plain. The MCP server comes first in the README, then the app.
