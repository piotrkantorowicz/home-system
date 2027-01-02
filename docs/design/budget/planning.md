# Budget — income, planning, categories and reports

Status: **approved 2027-01-02**

Epic: [#1432 — cover all income and expenses](https://github.com/piotrkantorowicz/home-system/issues/1432)

Prepared: 2027-01-02 (#1433)

Parent design: [Budget design](README.md). This document settles its follow-ups F2 (income), F3 (refunds) and F4 (recurring expenses, custom categories). Everything in the parent and in [bank-import.md](bank-import.md) still applies unless §12 says that it is replaced.

## 1. Summary

| Topic | Decision | Section |
|---|---|---|
| Categories | The 8 built-in ones plus the budget's own. Adults manage them. The key stays a text code. | §2 |
| Split expense | Two or more category lines that add up to the total. An expense with one category is stored as before. | §3 |
| Merchant | A new optional field on the expense. Reports group by it. | §4 |
| Receipt scan | An endpoint of the Assistant module, inside the daily token limit. It records nothing. | §5 |
| Recurring expenses | A due entry waits until somebody confirms or skips it. | §6 |
| Income | Its own record, private by default. It belongs to no envelope. | §7 |
| Monthly plan | One per month and scope, by category. Independent of envelope limits. | §8 |
| Refunds | F3 as proposed, extended to split expenses. | §9 |
| Statement import | Incoming, cash and foreign rows can be chosen, never ticked by default. | §10 |
| Reports | The server computes every total, with the same rules as the monthly summary. | §11 |

Still outside: bank balances, transfers between people, automatic bank sync, currency conversion, subcategories.

### Who sees what

"Scope" means the same everywhere in this document: **shared**, or **one person's own**. The two are never added together.

| Data | Owner / Adult | Child with login | Guest |
|---|---|---|---|
| Category names | See and manage | See | No access |
| Shared income, plan, recurring expenses, refunds, reports | Read/write | No access | No access |
| Own income, plan, recurring expenses, refunds, reports | Read/write | Read/write | No access |
| The same of a current managed member | Read/write | No access | No access |
| The same of another person with a login | No access | No access | No access |

These are the rules of parent §5. They are applied before filtering, counting and summing. A screen, a tool or an export that shows shared data never says that private data exists. Leaving, role changes and deletion of the household also follow parent §5.

## 2. Categories

### Storage

The 8 codes of today stay in code as **built-in** categories. A table `budget_categories` holds only what a household changed or added, unique on `(budget_id, code)`: `code`, `name`, `icon`, `colour`, `is_archived`, `revision`.

- A budget's categories are the built-in ones, overlaid with its rows. A built-in category without a row is active and has its translated name. So neither an existing nor a new budget needs rows to start with.
- A category that somebody adds gets a generated code: a version 7 UUID written as 32 hex digits. The code never changes, and a category is never deleted.
- `name` is empty for a built-in category that was not renamed. A new name is shown in both languages. Clearing it brings the translated name back.
- `icon` and `colour` are names from fixed lists, not free values. The interface maps each colour to one that has enough contrast in each theme.
- A name has 1 to 40 characters. A budget has at most 100 categories of its own.

Rejected: UUIDs for all categories. That would change every API and tool field and rewrite all history, and the built-in names could no longer be translated by code.

### Rules

- Two active categories cannot have the same name. Case and outer spaces do not count. The English and Polish names of a built-in category that was not renamed are taken too; the server keeps both lists, and a test compares them with the interface's texts. Commands that add, rename or restore lock the budget row, so two requests cannot both pass the check.
- `Other` can be renamed but not archived: the import falls back to it.
- An archived category cannot be chosen for a new expense, recurring expense or plan line. A correction may keep an archived category that the expense already has.
- An import rule (`bank-import.md` §5.1) that points at an archived category suggests nothing. It works again after a restore.
- A recurring expense with an archived category asks for another one when it is confirmed.
- A plan line with an archived category stays visible in its month. Copying a plan leaves it out.
- History shows a category's current name.
- Names belong to the whole budget. The form for a new category says that everybody who uses the budget sees the name.

### Migration and going back

- `expenses.category` and `category_rules.category` hold text already. They grow from 16 to 32 characters.
- `expense_revisions.request` and `.snapshot` are JSON and hold the category as a **number**, the position in the enum. They are not rewritten. New revisions add `CategoryCode` and keep writing the number, with the number of `Other` for a category that is not built in. Reading prefers the code and falls back to the number.
- `ExpenseRequest.Matches` compares the resolved code, so a retry of a request that was stored before the change is still recognised.
- The enum's order is frozen from now on. A test pins each number to its code.

The previous version can read all data until the first expense, or import rule, uses an added category; it cannot parse that code. So #1434 (storage) is released before #1435 (the screen). After that, a problem is fixed by a new version, not by going back.

### API

`category` stays a string in every request, response and MCP tool, so those fields keep their shape. Only the `categories` list of `get_budget_context` changes, from codes to code and name.

| Route | Purpose |
|---|---|
| `GET /categories` | All categories, archived included: code, name or empty, icon, colour, archived, revision |
| `POST /categories` | Add one. A repeated request fails on the name, so it cannot add a second one. |
| `PUT /categories/{code}` | Rename, change icon or colour |
| `POST /categories/{code}/archive`, `POST /categories/{code}/restore` | Archive or restore |

Changes take the expected revision, which is 0 for a built-in category without a row. `get_budget_context` returns the active categories with code and name; for a built-in one that was not renamed, the name is the English one.

## 3. Splitting an expense across categories

- A split expense has 2 to 20 lines, each with a different category and a positive amount. They add up to the expense's amount exactly; otherwise the request is refused.
- All lines share the envelope, payer, date and cost shares. Settling up uses the total and does not change.
- Table `expense_category_lines`, with key `(expense_id, category)`, has rows **only for split expenses**. `expenses.category` then holds the main category: the largest line, with ties going to the lower code. Codes are compared by ordinal value, in C#, here and in §9. No existing row changes.
- Requests carry either `category` or `lines`, never both. Responses always return both; an expense that is not split returns one line.
- **A correction never drops lines silently.** `category` alone on a split expense is refused. To undo a split, send `lines` with one line; it is stored as an expense that is not split. So a client that does not know lines yet cannot erase them.
- `CategoryCode` and `Lines` are part of the stored request and snapshot (§2). Null lines mean one category. `Lines` is an init property outside the constructor of `ExpenseRequest`, because EF cannot bind a collection there. `Matches` compares lines sorted by code.
- One shared query turns expenses into category amounts: the lines of split expenses, and the whole amount of the others. Summary, plan and reports all use it.
- **Counts come from expenses, not from lines.** Today's summary adds up counts per envelope and category, which would count a split expense several times.
- The category filter of the list finds an expense by any of its lines. Totals under that filter add only the matching lines, so that they agree with the summary's `gross`; refunds are not in the list. "Your share" is empty under the filter, because shares belong to the whole expense.
- The duplicate hint (parent §6) matches when the amount and date fit and the two expenses have at least one category in common. The amount is the expense's total. `GET /expenses` accepts `category` more than once for this.
- An imported row becomes an expense with one category. It can be split afterwards by correcting it.

Each line stores the expense revision that it belongs to, and lines of another revision are ignored. So if the previous version is put back, it shows a split expense under its main category, and an expense that is corrected there stays under one category after the upgrade. Totals agree in both cases.

## 4. Merchant

Expenses get two optional columns: `merchant`, up to 80 characters as shown, and `merchant_key`, normalised with the rule of `bank-import.md` §5.1.

- The import fills it from the bank's row, the receipt scan from the photo, and the form has an optional field.
- It is part of the stored request and snapshot. An older request without it still matches.
- In a correction, an omitted merchant is kept and an empty one clears it, so a client that does not know the field cannot erase it.
- Reports group by `merchant_key` and show the latest spelling within the caller's scope.
- Existing expenses stay without a merchant and appear as "No merchant". The note is free text, so nothing is guessed from it.
- A counterparty can be a person. The field is as visible as the expense and never leaves its scope.

## 5. Receipt scan outside the chat

`POST /api/assistant/receipts` takes one image and returns `total`, `occurredOn`, `merchant` and `category`, each of which may be empty.

- **Where:** the Assistant module. It already has the model client, the limits and the image checks. Budget gets no reference to a model, and no module references another one.
- **Categories:** the module calls `get_budget_context` in-process as the signed-in user, as the chat does. Somebody without budget access gets 403, and somebody without a household or whose household has no budget yet gets 404. The model is not called in these cases.
- **Model:** the deployment's configured one, Claude Haiku 5.5 by default. One call, without tools, with a fixed output schema.
- **Limits:** it counts as one request towards the requests per minute, and its tokens count towards the same daily allowance as the chat. Over a limit it answers with the chat's 429 and `reason`. A failed call is charged for what the provider reported.
- **The photo is untrusted input.** Text on it is data, not instructions. The server checks the answer: the amount by the money rules, a real date, a category from the list. What does not pass is returned empty, never corrected.
- A receipt in another currency returns an empty total and says why: `foreignCurrency` holds the code it shows. One that shows no currency is taken to be in the budget's.
- An answer that cannot be used, such as a refusal, returns every field empty. When the provider fails, the route answers 503.
- Neither the photo nor the text read from it is stored or logged.
- With the assistant off, the route answers 404. With a model that takes no images, it answers as the chat does for an attachment. The interface reads `GET /api/assistant` and hides the button in both cases.

Nothing is recorded. The user checks the form and saves it as any other expense.

## 6. Recurring expenses

`recurring_expenses` holds what an expense needs (envelope, amount, one category, funding source, payer, participants, note, merchant) and a schedule: every month, quarter or year, the first date, and an optional last date.

**Dates.** Each date is counted from the first one, not from the one before. A schedule that starts on 31 January gives 28 or 29 February and then 31 March.

**Entries.** Dates are calculated, not stored. A row in `recurring_entries`, with key `(recurring_expense_id, due_on)`, is written only when somebody decides: `Confirmed` with the expense, or `Skipped`. That key is what makes one date give at most one expense.

| Action | Effect |
|---|---|
| Confirm | Records the expense and the decision in one transaction. Amount, date, category, payer, participants, note, merchant and envelope can be changed for this time; the envelope only as in a correction (parent §4). An entry can be confirmed before its date. |
| Skip | Records the decision. No expense. |
| Miss a month | The entry stays due, next to the newer ones, until it is confirmed or skipped. |
| Pause | No new entries fall due. Those that were due already stay. |
| Resume | Dates that passed during the pause are written as skipped. |
| End | No entries after the last date. Older undecided ones stay. |
| Edit | Applies to all undecided entries. Another interval or first date means ending this one and adding a new one. |

- An undecided entry is never spending. It is not in the summary, the plan's actual, reports or settling up. The overview shows separately how much is still to come this month.
- Confirming uses the request identity of parent §6. The recurring expense and the due date are part of the compared request. A repeated request returns the same expense. A second person who confirms the same date gets a 409 that says it was decided already.
- Voiding the expense does not bring the entry back. Record the expense by hand if it is needed after all.
- If the envelope is archived, or the payer or a participant is no longer eligible, confirming asks for a valid one.
- Visibility follows the envelope. The envelope can change only as an expense's can (parent §4).
- The first date is at most one year in the past, so a new schedule cannot bring a flood of entries.
- The client sends the month it shows and compares dates with the user's own today. The server does not guess a time zone.
- A statement row for a confirmed entry shows as `PossibleDuplicate` through the existing rule.

## 7. Income

`incomes` is a separate record with its own history, built like expenses: amount, `received_on`, source (1 to 80 characters), optional note, shared or private, owner if private.

- **Who sees it:** the table in §1. New income starts as private.
- **Private or shared cannot be changed after saving**, as with envelopes. Void it and record it again. So no edit can publish a salary.
- Any adult may correct shared income. A child may record their own.
- It belongs to no envelope: an envelope groups spending.
- Create, correct and void follow parent §4 and §6: a reason, an expected revision, request identity, complete revisions.
- It never changes settling up.
- Moving one's own money to a joint account is not income. The plan has a field for it (§8).

The monthly summary returns for the chosen scope `income`, `spent` after refunds, and `difference`.

## 8. Monthly plan

One plan per budget, scope and month. It has amounts typed by hand and one optional amount per category. Nothing in it is required.

| | Shared plan | Own plan |
|---|---|---|
| Money in | Expected shared income, plus **expected contributions** of the adults as one sum | Expected own income |
| Set aside first | – | **To shared costs** |
| Per category | Planned, actual, left | Planned, actual, left |
| Still to assign | Money in − planned | Money in − to shared costs − planned |

- **Private income never feeds the shared plan**, neither as an amount nor as a hint. Contributions are one typed sum, without names.
- "To shared costs" stays in the person's own plan. It is not compared with the shared plan, because a difference would reveal a private number.
- Neither field has an actual value: the budget does not track transfers.
- **Actual is the summary's number** for the same month and scope: after refunds, archived envelopes included.
- A category with spending but no plan is shown with its actual. An empty amount means "not planned", and 0 means "nothing planned".
- Going over the plan only warns.
- "Copy last month" fills in what is empty and never changes what is set. It leaves out archived categories.
- The plan has a revision against lost updates, but no history, like limits.

**Plan and limits are independent.** A limit belongs to an envelope, a plan amount to a category across all envelopes of the scope. Neither is calculated from the other, and the overview does not add them up. Both only warn.

| Route | Purpose |
|---|---|
| `GET /plans/{month}?scope=&ownerPersonId=` | Plan with actual and left |
| `PUT /plans/{month}` | Save the whole plan with the expected revision |
| `POST /plans/{month}/copy-previous` | Copy last month |

## 9. Refunds

F3 in parent §7 is **confirmed**: its user flow, attribution, settlement effect, months and integrity rules. Additions:

- **Split expenses.** A refund stores an amount per category as well as per person. By default it is divided in proportion to what is left unrefunded in each category, with F3's rounding and ties going to the lower code. The user can enter the amounts per category instead. No category can get back more than it has left.
- **People and categories are divided separately**, each from the refund's total. So the choice of category never changes who owes what.
- **Summary.** Envelopes and categories return `gross`, `refunded` and `spent`, where `spent = gross − refunded`. Limits and the plan use `spent`.
- **Negative months.** `spent` can be below zero. An archived envelope is shown when it has any expense, refund or limit in the month; testing `spent > 0` would drop it from the list but not from the total. A chart draws no bar below zero, and the number is written.
- **Concurrency.** Recording or voiding a refund, and correcting or voiding the expense, lock the expense's row first.
- An expense with active refunds cannot be voided, and a correction can change only its **note and merchant**. Everything that the refund was calculated from is locked: amount, date, category or lines, envelope, funding source, payer and participants. To change those, void the refunds first.
- **Going back:** the previous version does not know refunds. It shows spending and balances without them and lets a refunded expense be changed. After the first refund, a problem is fixed by a new version, as in §2.

## 10. Statement import

### Which rows are offered

An own transfer is tested before the direction, and the currency is not tested at all. Otherwise a transfer would be offered as income or as a foreign row. The first match wins:

1. Not booked: skipped.
2. Own transfer: skipped, in either direction and any currency.
3. Money in: offered as **income or refund**.
4. Cash withdrawal: offered as an expense, **with a warning**.
5. Everything else: an expense, as today.

A row in another currency keeps its kind, and also **needs an amount** in the budget's currency.

The preview returns the kind of a row next to its status. **Only `New` rows of kind 5 in the budget's currency are ticked by default, and "Select all shown" ticks only those.** Every other kind is chosen row by row.

Cash and own transfers are recognised by the bank's type of operation. Alior's export has no types, and the codes that ING uses for them are not known, so neither gives any: their own transfers and withdrawals stay ordinary rows, ticked when money leaves the account, as today. The review says this for such a file.

### What the user does

| Row | Choice |
|---|---|
| Money in | Nothing, income (private or shared), or refund of an expense |
| Cash | Tick it. The review warns that cash expenses entered by hand would then count twice. |
| Other currency | Enter the amount; the bank's currency is not converted. The note starts with the original one, for example `12.00 GBP`, and the rest is cut to fit. |

**Cash:** people either import withdrawals, or enter cash purchases by hand. Budget has no cash account, so it cannot tell which purchase came from which withdrawal. Cash starts in the category `Other`.

**Refund suggestions:** visible expenses with the same merchant key, a date not after the row and enough left to refund. An exact amount comes first, then the latest date. At most five are shown, and none is chosen in advance. For a row in another currency, the amount is left out of the comparison, and the user enters how much of the refund counts.

### No row twice

`incomes` and `refunds` get the same `import_scope` and `import_source_key` as expenses, each with its own unique index on live rows. Three indexes cannot see each other, so the import checks **all three tables** under the existing lock per scope. For money in, it checks every scope that the caller sees. So a row that is already private income is not offered as a refund of a shared expense. An import with such rows first locks **all** scopes that the caller sees, in ordinal order, so that two imports at once can neither both pass the check nor block each other.

**Repeated requests.** Every row, whatever it becomes, gets its request ID as in `bank-import.md` §5.2, and it is kept in the history of the expense, income or refund. A retry looks in all three. The same rows return the original result; a row that is now of another kind, or differs otherwise, gives a 409. The response lists `expenseIds`, `incomeIds` and `refundIds`.

Source keys do not change. A foreign row's key uses the bank's amount, not the one the user enters, so another exchange rate does not import it again.

Income that looks like one entered by hand, with the same amount within two days, is a `PossibleDuplicate`, as for expenses. A row in another currency gets no such check in the preview, because its amount is not comparable. It runs when the user has entered the amount.

## 11. Reports and export

`GET /reports?from=&to=&scope=&ownerPersonId=`

- Returns these lists, each with gross, refunded and spent: the total, by month, by category, by envelope, by **month and category**, and by merchant. The total and the months also have income.
- Merchants are the 20 with the highest `spent`, with ties in ordinal order of the key, then the rest as one sum, and "No merchant".
- **Same rules as the monthly summary:** expenses by purchase date, refunds by the date they were received, income by the date it was received, voided records left out. A test compares the report of a year with its twelve summaries.
- A refund counts for the merchant, category and envelope of its expense.
- The comparison is with the range before: the same number of months when the range is whole months, otherwise the same number of days.
- A range has at most 120 months. The number of queries is fixed and does not grow with the range.
- The browser adds nothing up. The chart on the overview moves to this query.

**Export** (`GET /reports/export`) has one row per expense and category, per refund and category, and per income. Amounts are signed: income and refunds positive, expenses negative. Their sum is the report's income minus spent. The file is UTF-8 with a byte order mark. In Polish it uses `;` and a decimal comma, in English `,` and a point. Text that starts with `=`, `+`, `-`, `@`, a tab or a line break gets an apostrophe in front; amounts do not.

**Assistant:** its tools call the same handlers, so they have the same access and the same totals. Every write waits for Confirm. A year's report must fit `MaxToolResultTokens`, so the tool returns totals, never single expenses.

## 12. What this replaces

| Place | Before | Now |
|---|---|---|
| Parent §3, F2 | Income together with cash accounts | Income: §7. Balances, transfers and cash accounts stay deferred. |
| Parent §3, F3, and §7 "Deferred refund design" | Proposal | Confirmed, with §9 |
| Parent §7, F3 integrity | No correction while a refund is active | Note and merchant can be corrected: §9 |
| Parent §3, F4 | Deferred | Recurring expenses, planning and custom categories: §2, §6, §8. Receipt photos (#1461), rollover (#1460) and notifications (#1457) stay follow-ups. Custom cost shares stay deferred. |
| Parent §3, category | Fixed codes, no administration | §2 |
| Parent §6, possible duplicate | Same category | At least one category in common: §3 |
| Import §3, §11 D4 | Incoming, cash and foreign rows are skipped | Offered, not ticked: §10 |
| Import §4.2 | Uniqueness looks at expenses | Also at income and refunds: §10 |
| Import §4.3, §9 | `New` rows are ticked, also by "Select all shown" | Only ordinary rows in the budget's currency: §10 |
| Import §5 | The amount cannot be changed | Entered by the user for a row in another currency: §10 |
| Import §6 | The result lists expenses | Also income and refunds: §10 |
| Import §7 | Only the expense fields are stored | The merchant is one of them: §4 |

## 13. Changes to the child issues

Made on 2027-01-02, when this document was approved.

| Issue | Change |
|---|---|
| #1434 | No rows are created for existing budgets, and history is not rewritten. Released before #1435. |
| #1435 | Adults only. Says who sees a name. |
| #1436 | The endpoint belongs to the Assistant module. Depends on #1434 for the category names. |
| #1437 | Also fills the merchant. Depends on #1438 for the merchant field. |
| #1438 | Also adds the merchant field, because it changes the same request and snapshot, and lets the import fill it. |
| #1439 | Adds the merchant to the form and details. |
| #1440 | Depends on #1438 for the merchant. Missed entries stay due. Resuming skips the dates of the pause. |
| #1442 | Private by default. Private or shared is fixed after saving. |
| #1444 | New order of the row rules. Only own transfers that the bank marks can be left out. Depends on #1450. |
| #1445 | Expected contributions and "to shared costs". Depends on #1447 as well, for spending after refunds. |
| #1447 | Refunds of split expenses. Note and merchant stay editable. Depends on #1438. |
| #1449 | Checks income and refunds together. |
| #1450 | Brings the new order of the row rules, for cash and foreign rows. |
| #1451 | Merchant groups, and a range of at most 120 months. |
| #1453 | Signed amounts, and separators by language. |

The order that follows: #1434 → #1435, #1436 and #1438; #1438 → #1437, #1439, #1440 and #1447; #1442 → #1443; #1450 → #1444; then #1445, #1451 and the rest as their issues say.

## 14. Decisions

| # | Decision | Status |
|---|---|---|
| P1 | The shared plan has typed contributions; private income never feeds it; the own plan has "to shared costs" | Owner, 2027-01-02 |
| P2 | Income is visible like envelopes, private by default, fixed after saving; a child may record their own | Owner, 2027-01-02 |
| P3 | Only adults manage categories; everybody with budget access sees the names | Owner, 2027-01-02 |
| P4 | A missed recurring entry stays due and never counts by itself | Owner, 2027-01-02 |
| P5 | Cash withdrawals can be imported, unticked and with a warning (replaces D4 of the import for cash) | Owner, 2027-01-02 |
| P6 | The merchant is stored on the expense | Owner, 2027-01-02 |
| P7 | A refund of a split expense is divided in proportion, unless the user chooses | Owner, 2027-01-02 |
| P8 | After the first own category is in use, the app cannot go back to a version before #1434 (§2), and after the first refund not to one before #1447 (§9) | Owner, 2027-01-02 |
| P9 | `Other` can be renamed but not archived (§2) | Owner, 2027-01-02 |
| P10 | Existing expenses stay without a merchant (§4) | Owner, 2027-01-02 |
| P11 | Voiding a confirmed recurring expense does not make the entry due again (§6) | Owner, 2027-01-02 |
| P12 | With an active refund, only the note and merchant of an expense can be changed (§9) | Owner, 2027-01-02 |
