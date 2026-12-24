# nutrition.spec.ts — Nutrition Summary

Three describes: **page structure** (3 tests, independent), **with meal data**
(9 tests, serial, `mode: 'serial'`, timeout 180000), and **known totals** (1
test, independent — seeds its own isolated dates, no shared setup needed).

**Purpose**: the nutrition summary page — range presets, metric tiles, the
intake-vs-target chart, the macro split, and the paginated daily breakdown.

> **#208 redesign — behaviour change.** The custom from/to `DatePicker` range
> and the `Apply` button are **gone**. The range is now a three-option
> `SegmentedControl` (`7 days` / `30 days` / `90 days`, always ending today).
> The old "Totals" / "Daily average" cards and the distinct "Goal progress"
> panel are gone too — replaced by four `MetricTile`s (Avg intake, Avg
> protein, Days logged, Over-target days), a bar chart with a dashed target
> line, and a macro-split card. The daily breakdown is a CSS-grid list
> (`role="table"` / `"row"` / `"columnheader"`), not a `<table>`.

**Setup**:

- **Structure describe**: no setup; one test mocks `GET
  /api/v1/meals/nutrition-summary` → `[]` to force the empty state (there is no
  longer a guaranteed-empty past range to pick).
- **With-meal-data describe**: the `setup:` test imports a weekly plan via the
  import wizard and marks today's meals as eaten (the summary ignores planned
  meals). The "average-intake tile reflects the configured calorie goal"
  test configures goals via `/diet-planner/profile?section=goals` (raw
  `#dailyCalorieTarget` etc.).

**POM**: `pages/nutrition.page.ts`:

- `rangeGroup` — `getByRole('radiogroup', { name: /range/i })`
- `rangeOption('7'|'30'|'90')` — `rangeGroup.getByRole('radio', { name: '<n> days' })`
- `selectRange(n)` — clicks the option, awaits the `/nutrition-summary` GET
- The daily breakdown is a table where seven columns fit and a two-line list
  on narrower screens; the desktop project sees the table.
- `tableRows` — `getByRole('table').getByRole('row')`
- `getTableRowCount()` — row count minus the header row
- `pageSizeSelect` / `previousButton` / `nextButton` — the shared `Pagination`
- `expectEmptyState()` / `expectChartVisible()` / `expectMacroSplitVisible()`

## Tests — page structure

- **`range presets are visible and default to 7 days`** — `aria-checked` is
  `true` on the 7-day option, `false` on the others.
- **`switching to a longer range re-fetches the summary`** — `selectRange('30')`
  moves `aria-checked` to the 30-day option.
- **`an empty summary shows the empty state`** — with the mocked `[]` response,
  `/no meal data for the selected range/i` is visible.

## Tests — with meal data (serial)

- **`setup: import a weekly meal plan`** — imports `generateWeeklyPlan`, lands on
  `/diet-planner/calendar`. Cascades if it fails.
- **`metric tiles and the intake chart appear for the default 7-day range`** —
  `Avg intake` + `Days logged` tiles, `Intake vs Target` chart, `Macro split`
  card all visible.
- **`daily breakdown table has at least one row for the default range`** —
  `getTableRowCount() > 0`.
- **`a 90-day range … still renders`** — `selectRange('90')`, `Days logged` tile
  still visible.
- **`the average-intake tile reflects the configured calorie goal`** — after
  saving `dailyCalorieTarget: 2000` and seeding one eaten day 11 days ago (the
  averages leave today out), the Avg-intake tile's hint in the 30-day range
  states the goal status and the 2 000 kcal target.
  Cross-spec state — this goal and that day persist for the run.
- **pagination** — defaults to `25`; `setPageSize` updates the selector;
  Previous is disabled on page 1.

## Tests — known totals

- **`known completed meals show exact daily, chart, and average totals`** —
  `seedKnownNutritionDays` (`utils/seed.ts`) plants one product/recipe with
  round macros (200 kcal / 20 g protein / 25 g carbs / 8 g fat / 4 g fiber per
  serving) on two dates 12-13 days ago, well outside any other spec's current-
  week data. Asserts the exact daily-breakdown row for both dates, the
  chart bar's accessible label (`role="img"`, `"<date>: <kcal> kcal"`) for
  both, and the Avg-intake tile against the API's days over the visible
  30-day window without today (computed in the test, not hardcoded, since
  other specs also log meals in that window).

## Acceptance

The summary shows the selected preset range; its averages, macro split and
over-target figures leave today out. It reflects a configured calorie goal,
paginates the daily breakdown, and gives the intake chart accessible per-day
labels.

## Gaps

- The chart's dashed target line / bar heights
- Macro-split percentages
- Mobile layout
