# Playwright — E2E Rules

> How to run and write end-to-end tests in general (locators, waiting, page objects, mocking) is in the plugin skill
> `frontend:playwright-e2e`. This page holds what is specific to this repo.

The suite runs against the real stack: Vite dev server, backend API, PostgreSQL, Authentik.

## Setup that exists (`e2e/`)

```
e2e/
  playwright.config.ts        chromium only, 4 workers, fullyParallel, dotenv → e2e/.env
  shared/
    auth.setup.ts             logs in four worker users plus a reserved invitee, saves storage state
    auth-paths.ts             authStatePath(workerIndex), credentialsFor(workerIndex)
    global-teardown.ts
  diet-planner/
    fixtures/                 `test` / `expect`, per-worker storageState and OIDC refresh
    pages/                    Page Object Models and shared screen helpers
    utils/                    API-level seed/cleanup helpers
    products.spec.ts
  household/                  invitation flows; reuses diet-planner auth fixture
  notifications/              route-mocked inbox and channel flows; reuses auth fixture
docs/e2e/README.md            prerequisites, env vars, per-area notes
```

- **Chromium only.** Cross-browser is not a goal for a self-hosted home app; do not add
  projects without a reason.
- **One Authentik user per worker** (`E2eWorker0..3`) plus a reserved invitee for
  household invitation tests. Tests in different workers can still touch shared
  household data; tests in the same worker must use unique names/ids.
- `webServer` reuses a running Vite on `:5173`. Backend + Authentik must already be up —
  `scripts/stack.sh up infra api` first. `docs/e2e/README.md` has the details. The suite
  needs only `infra`, `photos` and `api`, and `api` brings the other two. `scripts/stack.sh status` exits 1 while `ui` or `telemetry` is down; for the suite that is fine.
- `timeout: 60s`, `actionTimeout: 15s`, `trace: on-first-retry`, `retries: 2` on CI.

## Writing a spec

```ts
import { expect, test } from './fixtures';
import { DashboardPage } from './pages';

test('Open meal plan opens the calendar', async ({ page }) => {
  const dashboard = new DashboardPage(page);
  await dashboard.goto();

  await dashboard.fullPlanLink.click();
  await expect(page).toHaveURL('/diet-planner/calendar');
});
```

- `test` / `expect` from the local `./fixtures` — that is where auth state is wired.
- Arrange through the API (`utils/seed.ts`) when the UI path is not what the test is about.
- Clean up what you create (`utils/cleanup.ts` in `afterEach`) — the databases are shared
  across runs.

## Page Object Models

```ts
export class ProductsPage extends BasePage {
  readonly createButton: Locator;
  readonly nameInput: Locator;

  constructor(page: Page) {
    super(page);
    this.createButton = page.getByRole('button', { name: /add product/i });
    this.nameInput = page.getByLabel(/name/i);
  }

  async goto() {
    await this.page.goto('/diet-planner/products');
    await this.createButton.waitFor();          // page is ready when its primary action is
  }

  row(name: string) {
    return this.page.getByRole('row', { name });
  }
}
```

- `grep -r networkidle e2e` stays empty: SignalR and the refetches of TanStack Query keep the network busy.
- Names as a regex (`/save profile/i`), so that a small change of the text does not break the suite, but specific enough not to
  match two buttons.
- A `data-testid` is shared with the component test. Change it in both.
- Quirks of Radix and react-day-picker (a selected day toggles off when clicked again, selects open in a portal) are helpers in
  the page object, not in every spec.

## Environment

`e2e/.env` (git-ignored, `.env.example` committed): `TEST_USER_PASSWORD` for worker
users and invitee, optional `API_BASE_URL`. Playwright's frontend URL is fixed at
`http://localhost:5173` in `playwright.config.ts`. No secrets in specs.

## Running

```bash
cd e2e
npm test                        # whole suite (~4 min)
npm test diet-planner/profile   # one spec
npm run test:ui                 # interactive
npm run test:debug              # step-through
```

E2E runs nightly against the real stack and also on PRs
targeting `main` (`.github/workflows/e2e-nightly.yml`, `workflow_dispatch` for on-demand runs;
see `docs/e2e/README.md` § Nightly CI). The PR run is report-only for now — not a required
status check, while flake rate is being watched (issue #379). Run it locally before shipping
UI flows.
