# products.spec.ts — Products

**Purpose**: products CRUD and search — happy paths for create, read (search), update, delete plus client-side validation for required name.

**Setup**: each test creates a uniquely-named product (`Date.now()` suffix) so parallel runs and cleanup don't collide. Created IDs are tracked by the auth fixture (responses to `POST /api/v1/products`) and deleted in the global teardown.

> **Two layouts** — wide screens show a native `<table>`, narrow ones a list of rows (`role="list"`, named "Products").
> A container query picks one. Both are in the DOM and CSS hides the other, so role locators find only the visible one,
> while text locators need `.filter({ visible: true })`. `rowFor` matches the table only. Row actions (Edit / Delete) are
> behind a "…" menu whose content Radix portals to `document.body`.

**POM**: `pages/products.page.ts`:

- `createButton`: `getByRole('link', { name: /add product/i })` — link to `/products/new`
- `searchInput`: `getByPlaceholder(/search/i)`
- `createProduct(data)`: navigates to the new-product form, fills name + nutrition spinbuttons, clicks Save, waits for redirect to the list page
- `searchFor(query)`: fills the search input and waits for `GET /api/v1/products`
- `rowFor(name)`: `getByRole('row', { name })`
- `openRowMenu(row)`: clicks the row's `Actions` ("…") button; Edit / Delete are
  then queried at the page level as `getByRole('menuitem', { name: /^edit$/i | /^delete$/i })`

## Tests

### `user can create a product with nutrition values`

- **Given** the user is on `/diet-planner/products` (clean state for the new product name)
- **When** `createProduct({ name: 'E2E Product <ts>', calories: 150, protein: 12, carbs: 18, fat: 6 })` runs
- **Then** the URL becomes `/diet-planner/products` (redirect after save) and the new product row is visible after searching for the name
- **Selectors**: form fields use `getByRole('spinbutton', { name: /calories|protein|carbs|^fat/i })` — note the anchored `^fat` to disambiguate from the (absent) "saturated fat" field
- **API**: `POST /api/v1/products` — response is intercepted by the auth fixture and the new ID is added to `playwright/.test-data.json` for teardown.

### `user can search for products by name`

- **Given** the user is on `/diet-planner/products`
- **When** the user searches for `chicken`
- **Then** either the table or the empty-state message (`/no products/i`) is visible within 10 s
- **Notes**: tolerates an empty backend; the test only proves the search input dispatches a request and the UI handles both result shapes.

### `product form shows required-field error when name is empty`

- **Given** the user is on the new-product form
- **When** the user clicks Save without filling the name
- **Then** the error message `/product name is required/i` is visible
- **Notes**: tests the client-side zod validation on the name field — no API call is made.

### `user can edit an existing product`

- **Given** a product `Edit Product <ts>` exists with `calories: 100`
- **When** `editProduct(name, { calories: 250 })` navigates to the edit page, updates calories, and clicks Save
- **Then** the detail page shows the text `/250/`
- **Selectors**: `openRowMenu(row)` opens the "…" menu, then `getByRole('menuitem', { name: /^edit$/i })`; Save button matches `/save|update/i` to handle the difference between create and edit copy
- **API**: `PUT /api/v1/products/{id}` — followed by URL change to the product detail route

### `user can delete a product and it disappears from the list`

- **Given** a product `Delete Product <ts>` exists
- **When** `deleteProduct(name)` opens the confirm dialog and clicks Delete
- **Then** after re-navigating to the list, `expectProductNotFound(name)` searches for the name and sees the empty state
- **Selectors**: `openRowMenu(row)` → `getByRole('menuitem', { name: /^delete$/i })` → confirm dialog is `getByRole('dialog')` containing `/delete product/i`; the inner Delete button is matched by `/^delete$/i`
- **API**: `DELETE /api/v1/products/{id}`

### `the list shows rows on narrow screens and a table that fits on wider ones`

- **Given** a private product with a long name and no macros, created through the API
- **When** the list, filtered to that name, is shown at 390, 768 and 1104 px
- **Then** at 390 and 768 px the rows are visible and the table is hidden; at 1104 px it is the other way round, and the table does not scroll sideways
- **API**: `POST` and `DELETE /api/v1/products` — the test deletes its own product

## Acceptance

Products CRUD surface works with form validation. Created entities are cleaned up automatically by the global teardown.

The mixed-unit journey in `recipes.spec.ts` also creates a product with `ml`, density `1`, and fiber `7.5 g`, then reloads its detail to verify unit and fiber persistence. Recipe nutrition verifies density conversion through the real backend.

## Gaps

- Macro percentage validation (e.g., protein + carbs + fat shouldn't exceed 100% of calories)
- Server-side error display (e.g., 409 conflict on duplicate name)
- Units beyond `g` and `ml`, and non-unit density conversion
- Search debounce and clearing
- URL-state preservation for active search query
