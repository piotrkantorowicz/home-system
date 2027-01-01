# Frontend — ESLint, Prettier, Husky

Source of truth is the config in `src/ui/`. This page explains the intent; do not copy the
snippets back into the repo — edit the real files.

## ESLint (`src/ui/eslint.config.ts`, flat config, ESLint 9)

```
js.configs.recommended
typescript-eslint  strictTypeChecked + stylisticTypeChecked   (projectService: true)
react-hooks v7     recommended  + exhaustive-deps: error      (includes React Compiler rules)
react-refresh      only-export-components: warn (allowConstantExport)
jsx-a11y           recommended
import             no-duplicates: error, order: warn (alphabetised, groups, newlines)
project rules      no-explicit-any, consistent-type-imports, no-non-null-assertion,
                   prefer-nullish-coalescing, prefer-optional-chain, no-floating-promises,
                   await-thenable, no-unused-vars (^_ ignored), no-console (warn/error allowed),
                   prefer-const, no-var, eqeqeq
e2e override       relaxes unsafe-* / floating-promises for Playwright specs
eslint-config-prettier last — formatting is Prettier's job
```

Rules that bite most often and how to satisfy them:

| Rule | Do |
|---|---|
| `consistent-type-imports` (+ `verbatimModuleSyntax`) | `import type { X }` for types; `import { type X, y }` when mixed |
| `no-floating-promises` | `await`, `void promise`, or return it |
| `no-non-null-assertion` | narrow with a guard; never `!` |
| `no-explicit-any` | `unknown` + guard; if truly unavoidable, `// REASON: …` on the same line |
| `import/order` | external → `@shared` → `@modules` → parent → sibling → `import type` (auto-fixable) |
| `react-hooks/exhaustive-deps` | fix the deps; move the callback inside the effect; never disable |
| `react-refresh/only-export-components` | keep non-component exports (schemas, constants) in separate files |

`eslint-disable` is allowed only with `// REASON:` on the same or previous line.

## Import cycles (`src/ui/.oxlintrc.json`)

`oxlint` finds import cycles, and nothing else: one through an alias, a re-export or an `import type` counts too. It does
not follow a dynamic `import()`. To fix a cycle, move what both files need to a third one. `npm run lint` runs it before
ESLint; `src/test/importCycles.test.ts` checks that it still reports a cycle.

## Modern JavaScript

| Need | Use |
|---|---|
| A sorted copy, or a grouping | `toSorted` and `Object.groupBy` (`lib` is ES2024), not `[...x].sort()` or a `reduce` |
| Enter that submits | `isSubmitEnter` from `@shared/lib/keyboard`: it skips IME confirmation, Safari's `keyCode === 229` included |

## Major versions

- MSW 3: the `server.listen` option `onUnhandledRequest` is now `onUnhandledFrame`
  (`src/test/setup.ts`). The old name fails type-check.

## Prettier (`src/ui/.prettierrc`)

```json
{ "semi": true, "singleQuote": true, "trailingComma": "all", "printWidth": 100,
  "tabWidth": 2, "arrowParens": "always", "endOfLine": "lf",
  "plugins": ["prettier-plugin-tailwindcss"] }
```

Single quotes. Tailwind classes are sorted by the plugin — never hand-order them. The
`format-on-edit.sh` hook runs Prettier on every file an agent writes under `src/ui` and `e2e`.

## TypeScript

`tsconfig.app.json` is strict (see `frontend-react-typescript.md`). `npm run type-check` is
`tsc -b` over the project references (`tsconfig.app.json` + `tsconfig.node.json`, both `noEmit`); `npm run build` is `tsc -b && vite build`, so a type error fails both.

## Scripts (`src/ui/package.json`)

| Script | Purpose |
|---|---|
| `dev` | Vite dev server on `:5173`, proxies `/authentik` to `:9000` |
| `build` | `tsc -b && vite build` |
| `lint` / `lint:fix` | `lint:cycles`, then ESLint / ESLint with `--fix` |
| `lint:cycles` | oxlint, import cycles only |
| `format` / `format:check` | Prettier over `src/**/*.{ts,tsx,css,json}` |
| `type-check` | `tsc -b` — the root `tsconfig.json` is references-only, so `tsc --noEmit` on it checks nothing |
| `test` / `test:ui` / `test:coverage` | Vitest watch / UI / single run + v8 coverage |
| `check` | type-check + lint + a single Vitest run |
| `generate:api:<module>` | `openapi-typescript` from the running backend → `modules/<module>/api/generated/schema.ts` |
| `prepare` | copies the hooks from `.husky` into the clone's git folder; runs with every `npm ci` |

## Git hooks (`.husky/`, repo root — POSIX `sh`, not bash)

| Hook | What it does |
|---|---|
| `pre-commit` | `lint-staged` in `src/ui` (ESLint `--fix` + Prettier on staged `ts/tsx`, Prettier on `json/css/md`), then `scripts/verify.sh --staged --no-integration` — path-aware backend/frontend/e2e checks; integration tests run in `scripts/verify.sh --branch` and CI. Of the UI tests it runs those related to the staged files, and all of them when Vitest cannot tell (styles, texts, configuration, test setup, a deleted file); the production build is left to `--branch` and CI. ESLint uses a cache here only; the first commit in a new worktree fills it |
| `commit-msg` | `commitlint` (`@commitlint/config-conventional`, lower-case subject, header ≤ 72) |
| `pre-push` | branch name must match `<type>/<issue>-<kebab-slug>` |

Git runs copies, which all worktrees share, so switching branches does not change them. After a change in `.husky`, install
them again: `npm --prefix src/ui run prepare`.

Hooks need `src/ui/node_modules` — a fresh clone or a new git worktree must run
`cd src/ui && npm ci` before the first commit.

## What `scripts/verify.sh` skips

A check that passed is skipped until something it can depend on changes. The summary says so, and `--fresh` runs everything.

- What counts, staged or not: the files of its area (backend, UI or e2e), ignored settings files, `verify.sh`, the installed
  packages and the versions of .NET or Node. `area_files` lists what an area does not read; everything else counts.
- A check is remembered only after it passed and when no file changed during the run. Backend tests also need a build in the
  same run, so `--no-build` proves nothing for later.
- A full check covers the smaller one of the hook, not the other way round: a commit right after a green `--branch` runs
  nothing again.
- Not noticed: a change outside the repo, such as another Docker image under the same tag. Use `--fresh`.
- What passed is kept per checkout in its git folder (`verify-passed/`), for 14 days. CI does not use the script.

Backend test projects run three at a time, each with its own output. `VERIFY_TEST_JOBS=1` runs them one after another.

## CI (`.github/workflows/`)

- `frontend-ci.yml` — on `src/ui/**` changes, in parallel: lint; Vitest in two shards; type-check, format:check and build
- `backend-ci.yml` — in parallel: `dotnet format --verify-no-changes`; build and `dotnet test` (a PR runs the test projects it can affect, a push all of them)
- In both, the last job carries the name of the required check and fails unless every job before it passed. A new job goes into its `needs`
- `pr-hygiene.yml` — every PR: commitlint on commits + PR title (with the PR number that a squash adds), branch name, linked issue, `CLAUDE.md` ↔ `AGENTS.md` sync
- `e2e-nightly.yml` — nightly (03:00 UTC) + `workflow_dispatch` + PRs targeting `main`: the Playwright suite against the real stack (Docker infra, backend, Vite); the PR run is report-only, not yet a required check — see `docs/e2e/README.md` § Nightly CI

Anything green locally via `scripts/verify.sh --branch` is green in CI; the two run the same commands.
