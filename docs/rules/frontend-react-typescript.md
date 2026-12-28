# React 19 + TypeScript 5.9 — Core Rules

> The general rules (types, components, `ref`, React 19, hooks, state, forms, accessibility) are in the plugin skill
> `frontend:frontend-conventions`. This page holds what is specific to this repo.

## TypeScript

Baseline is `tsconfig.app.json`. Do not weaken any of these:

```jsonc
"strict": true,
"exactOptionalPropertyTypes": true,     // `foo?: string` ≠ `foo: string | undefined`
"noUncheckedIndexedAccess": true,       // arr[i] is T | undefined
"noImplicitReturns": true,
"noUnusedLocals": true, "noUnusedParameters": true,
"noFallthroughCasesInSwitch": true,
"noUncheckedSideEffectImports": true,
"verbatimModuleSyntax": true,           // `import type` is mandatory for types
"erasableSyntaxOnly": true,             // no enums, no namespaces, no parameter properties
"moduleResolution": "bundler", "module": "ESNext", "target": "ES2022", "jsx": "react-jsx"
```

## React

- `export default` only for `pages/*`, which `React.lazy` loads.
- The React Compiler is on (`vite.config.ts`, and in Vitest too), so there is no hand memoisation. `eslint-plugin-react-hooks` v7
  reports what the compiler would skip.
- Radix `asChild` works with `ref` as a prop.

### State

| Kind | Where |
|---|---|
| Server state | TanStack Query — `queryOptions` + `useQuery` / `useSuspenseQuery` / `useMutation` |
| Global UI state (theme, toasts, current household) | React Context in `shared/context` or a module's provider; split contexts by update frequency |
| Local | `useState`; `useReducer` with a discriminated-union action for multi-field state |
| URL state (filters, page, tab) | search params via React Router — not `useState` |
| Persisted preferences | `usePreferences` (kept in localStorage, saved with the account) |

No Zustand / Redux. If a context re-renders too much, split it — do not add a store.

### Forms — react-hook-form + Zod 4

```tsx
const schema = z.object({
  name: z.string().trim().min(1, t('validation.required')),
  email: z.email(t('validation.email')),          // Zod 4: top-level validators, not z.string().email()
  targetMl: z.coerce.number().int().min(500).max(6000),
});
type FormValues = z.infer<typeof schema>;

const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues });
```

- Messages of the schema go through `t()`.
- A component that calls `useForm` starts with `'use no memo';`.
  `src/ui/src/test/reactHookFormCompiler.test.ts` fails without it.
- The shared `Field` component links label, input and message.
- Errors of a submit are shown through `ToastContext`.

### Suspense & errors

- Every lazy page is wrapped in `SuspenseWrapper`; data-heavy sections may use
  `useSuspenseQuery` inside their own `<Suspense fallback={<Skeleton />}>`.
- `react-error-boundary` (`shared/components/ErrorBoundary`) around each module route tree.
  No custom class boundaries.

### Accessibility

- Radix for everything that manages focus.
- `focus-visible:ring-2` is in the primitives. Do not remove it.

## i18n

- All user-visible text through `useTranslation('<namespace>')` — no literals in JSX.
- Add both `en` and `pl` keys in the same commit. `src/ui/src/shared/lib/i18n.test.ts` fails when a key is in one
  language only, or when a plural (`_one` and `_other` in English) lacks its Polish `_few` or `_many` form.
- Nothing checks that a key used in code exists: one that is missing in both languages is not reported.
- One label per element in the active language — never render both languages.

## Errors

- The `openapi-fetch` clients return `{ data, error }`. Throw the error, so that TanStack Query sees it.
- `console.error` only in infrastructure code: `client.ts`, `tokenInterceptor.ts`.
