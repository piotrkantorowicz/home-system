# Review checklist

What a review checks in this repo, on top of the rule docs for the changed area and the shared
conventions. 🔴 blocks the merge, 🟡 should be fixed.

## Backend

**Module coupling** 🔴

- A module imports another module's Domain or Infrastructure project.
- A module injects another module's repository or `DbContext`, or uses its EF entity types.

**DDD** 🔴

- An aggregate or entity has no private parameterless constructor for EF Core.
- The Application layer returns a domain object instead of a DTO.
- An integration event is published to the bus directly, not through the outbox.
- A state change raises no domain event where one is needed.

**CQRS** 🔴

- `ICommandHandler<,>` or `IQueryHandler<,>` is injected instead of the dispatcher.
- A query handler loads full aggregates instead of `AsNoTracking()` and `Select()`.
- One handler calls `CommitAsync()` more than once.

**EF Core** 🟡

- A query runs inside a loop.
- A read query has no `AsNoTracking()`.

## Frontend

**Boundaries** 🔴

- A module imports another module's internals, not its `index.ts`.
- Something in `shared/` imports from `modules/`.
- A utility file imports React.

**React** 🔴

- A side effect runs during render.
- Business logic sits inside JSX.

**Server state** 🟡

- A query key is written by hand instead of taken from the module's `queryKeys`.
- A mutation does not invalidate every query whose data it changes.

**Components** 🟡

- Props are passed down more than two levels.
- A class name is built from strings, so Tailwind cannot see it.

**Text** 🟡

- New user-facing text has no `en` and `pl` key.
