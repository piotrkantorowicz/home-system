# Frontend — Performance

> When to memoise by hand, and what the React Compiler needs, is in the plugin skill `frontend:frontend-conventions`. The compiler is
> on in this repo.

Children from other libraries that compare by identity (Radix `onOpenChange`, charts) still need stable references. Define
constants outside the component; the compiler takes care of callbacks.

## Avoid the classic re-render traps

```tsx
// ❌ new object every render, defeats any memoisation
<MacroBar config={{ showLabels: true }} />
// ✅
const MACRO_BAR_CONFIG = { showLabels: true } as const;
<MacroBar config={MACRO_BAR_CONFIG} />
```

- Split contexts by update frequency (`ThemeContext` rarely, `ToastContext` often). A component
  that only needs `theme` must not re-render on every toast.
- Lift expensive derived data into the query layer (`select` on `queryOptions`) so it is computed
  once per fetch, not once per render.

## Code splitting

- Every page is `React.lazy` in the module's `index.ts`; the router wraps it in
  `SuspenseWrapper`. Nothing else needs manual splitting unless a dependency is heavy
  (`recharts` already sits behind the pages that use it).
- `vite.config.ts` splits `react`, `@tanstack/react-query`, `react-router-dom` into vendor chunks.
  Add a chunk only when the bundle visualiser shows a >100 kB dependency shared by few routes.

## Data fetching

```ts
// prefetch on intent
const queryClient = useQueryClient();
<Link to={`/diet-planner/products/${id}`} onMouseEnter={() => void queryClient.prefetchQuery(productOptions(id))} />

// parallel, not waterfall
const [goals, schedule] = useQueries({ queries: [goalsOptions(), mealScheduleOptions()] });
```

- Data is shared by a household, so `staleTime` and `refetchOnWindowFocus` are TanStack's
  defaults: refetch on page open and on return to the foreground. Raise `staleTime` per query
  only for data nobody else changes.
- A failed background refetch keeps the content (`shared/api/queryClient.ts`); 403 and 404 do
  not. Query functions throw `httpError` so the status is known.
- `placeholderData: keepPreviousData` on paginated lists — no flash of empty table.
- Mutations invalidate by key prefix (`queryKeys.products.all()`), never `queryClient.clear()`.
- Lists are paged server-side (`PagedList<T>`); never fetch "all" and filter in the client.

## Assets

- `<img loading="lazy" decoding="async" width height>` — dimensions always, to avoid layout shift.
- Icons: `lucide-react` named imports only (tree-shakeable); no icon fonts.

## Measuring before optimising

1. React DevTools Profiler — find the wasted render first.
2. Lighthouse / Web Vitals targets: LCP < 2.5 s, INP < 200 ms, CLS < 0.1.
3. `npx vite-bundle-visualizer` — what is in each chunk.
4. TanStack Query DevTools — cache hits, refetch storms.

An optimisation PR includes the before/after numbers from one of these.
