# snacks.spec.ts — Products eaten without a planned meal

**Purpose**: a snack is recorded, changed and deleted from the day view and from Today.

**Setup**: each test seeds the meal schedule and a product of its own (100 kcal in 100 g).

**POM**: `pages/calendar.page.ts`. Today uses the same dialog and the same row menu.

- `addSnack(product, amount, slot)`, `changeSnackAmount(product, amount)`, `deleteSnack(product)`
- `snackMenu(product)`: the menu of a snack, which is named by its products

## Tests

- **`a snack is added, changed and deleted in the day view`**: 60 days back, so that the day is empty. The eaten calories follow each
  step and are still right after a reload.
- **`a snack is added from Today`**: the snack shows in the meals of today, and is gone after it is deleted.

## Gaps

- Snacks for a managed member
