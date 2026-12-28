# Monthly expenses and savings

A web app that reads CSV files from any bank and shows what was spent each month. It runs in the browser, can be installed on a phone or computer, and works offline.

**App:** https://arnieleibnichts.github.io/monthly-expenses/

Files are read on the device and never uploaded. Transactions are stored in the browser's own database, without encryption. Account, card, customer and contract numbers are removed before anything is saved. Each device keeps its own data.

## No real bank data in this repository

This repository is public. Put real files in `private/`, which Git ignores. `npm run check:private-data` refuses other CSV files, backup files and any IBAN that is not on a short list of invented ones. It runs before each commit and before each deployment. The files in `tests/fixtures/` are invented.

## Development

Needs Node 24.

```sh
npm ci                # also switches on the check before each commit
npm run dev           # development server
npm run typecheck
npm test              # unit and database tests
npm run build
npm run test:e2e      # browser tests against the built app
```

The browser tests need `BASE_PATH=/monthly-expenses` for the build. Set `E2E_BROWSERS=chromium` to skip WebKit.

| Folder | Holds |
| --- | --- |
| `src/domain` | Calculations as plain functions, without access to the screen, the database or the clock |
| `src/data` | The Dexie database, imports and corrections |
| `src/ui` | Screens and charts |
| `src/pwa` | Updates, storage and installation |

Two rules to keep:

- The matching key in `src/domain/csv/match.ts` must never change, because stored keys cannot be recalculated.
- Every change to the database layout needs a new Dexie version and an upgrade test.

Library updates are reviewed before they are merged. Nothing merges them automatically.

## Publishing

Every push to `main` runs all checks and publishes to GitHub Pages. If a check fails, nothing is published. To go back, revert the commit.
