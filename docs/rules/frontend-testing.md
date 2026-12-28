# Frontend — Testing (Vitest + Testing Library + MSW)

> The general rules (how to find elements, waiting, what to fake, what to test) are in the plugin skill
> `frontend:frontend-conventions`. This page holds what is specific to this repo.

## Stack

| Layer | Tool |
|---|---|
| Unit / component / hook | Vitest 4 (`globals: true`, jsdom) + `@testing-library/react` 16 |
| User events | `@testing-library/user-event` |
| DOM matchers | `@testing-library/jest-dom/vitest` (imported in `src/test/setup.ts`) |
| API mocking | MSW 3 — `src/test/mocks/{handlers,server}.ts` |
| E2E | Playwright — see `frontend-playwright.md` |

Config: `src/ui/vitest.config.ts`. `testTimeout: 15000` (lazy page imports), `e2e/**` excluded,
aliases mirror `vite.config.ts`. Coverage is reported (v8) but not thresholded — new code is
expected to arrive with tests per `definition-of-done.md`, not to chase a percentage.

## Setup (`src/test/setup.ts`)

```ts
import '@testing-library/jest-dom/vitest';
import { server } from './mocks/server';

server.listen({ onUnhandledFrame: 'error' });  // top level: patches fetch before any client module captures it
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
```

MSW handlers match the **absolute** API URL (`http://localhost:5050/api/v1/…`) because the
`openapi-fetch` clients are created with a base URL. A test that needs a different response
calls `server.use(http.get(...))` inline — it is reset after each test.

A request that no handler answers fails like a server that is down, and MSW prints its method and URL with
`console.error`. Add a handler for it, and return an error from it when the test means the request to fail. A full run
prints no such message. Some requests still go out for real: URLs that look like a file (`.json`, `.png`, `/node_modules/`),
`fonts.googleapis.com` and `@vite` paths, and requests whose handler returns `passthrough()`. A handler that returns nothing
passes the request on to the next one that matches, so it goes out only when none of them answers.

## Where tests live

Co-located: `Component.test.tsx` next to `Component.tsx`, `useGoals.test.ts` next to
`useGoals.ts`. No `__tests__` folders. Shared fixtures in `src/test/`.

## Component tests

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { productFactory } from '@/test/factories/product';

import { ProductCard } from './ProductCard';

describe('ProductCard', () => {
  it('shows the product name', () => {
    render(<ProductCard product={productFactory({ name: 'Oats' })} />);
    expect(screen.getByRole('heading', { name: 'Oats' })).toBeInTheDocument();
  });

  it('calls onSelect with the id when the select button is clicked', async () => {
    const onSelect = vi.fn();
    render(<ProductCard product={productFactory({ id: 'p1' })} onSelect={onSelect} />);

    await userEvent.click(screen.getByRole('button', { name: /select/i }));

    expect(onSelect).toHaveBeenCalledExactlyOnceWith('p1');
  });
});
```

- The setup file does not initialise i18n. A test that checks text loads the real translations with
  `initI18n([<module>Module])` from `@shared/lib/i18n`, in `beforeAll` or `beforeEach`, and asserts on that text.
  A test that needs an instance of its own builds one with `createInstance()` and renders inside `I18nextProvider`.
- English is the default. `i18n.changeLanguage('pl')` also writes to `localStorage`, where the next `initI18n` in the
  same file reads it. A test that switches the language therefore switches it back, or every test in the file sets
  its own.
- A test that does not check translated text may stub `useTranslation` with `vi.mock('react-i18next', …)`, where `t`
  usually returns the key. Such a test cannot notice a missing or wrong translation.
- Components that use queries render inside `createWrapper()` from `src/test/utils/queryWrapper.tsx`
  (fresh `QueryClient`, `retry: false`).
- Components that use router hooks render inside `createMemoryRouter` / `RouterProvider`.

The e2e suite uses the same `data-testid` values. Change them in both.

## Hook tests

```ts
import { renderHook, waitFor } from '@testing-library/react';

import { createWrapper } from '@/test/utils/queryWrapper';

import { useGoals } from './useGoals';

it('maps the DTO into the view model', async () => {
  const { result } = renderHook(() => useGoals(), { wrapper: createWrapper() });

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(result.current.data?.calories).toBe(2200);
});
```

## Factories

`src/test/factories/<entity>.ts` — plain functions with overrides, deterministic ids
(`String(++counter)`), no faker. Keep the wire shape (the generated DTO), not the view model,
unless the factory is explicitly for a mapped type.

## Rules

- Both languages give a label: a test for text that is built from keys checks `en` and `pl`.
- Custom widgets have a test for their `aria-*` attributes. Radix primitives need none.
- A light stub with `vi.mock` is fine for `userManager`, `ToastContext` and `react-i18next` (see *Component tests*).
  Everything else is faked with MSW.
