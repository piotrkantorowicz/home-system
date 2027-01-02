# Budget — bank statement import

Status: **approved 2026-10-25; bank profiles verified per fixture in #670**

Epic: [#668 — import expenses from bank statements](https://github.com/piotrkantorowicz/home-system/issues/668)

Prepared: 2026-10-25 (#669)

Parent design: [Budget design](README.md), deferred follow-up F1 (§3). Everything in that document still applies unless this one says otherwise: money rules (§4), access (§5), duplicate hints and request identity (§6), API conventions (§8).

Extended by [planning.md](planning.md) §10 (incoming rows) and §4 (merchant), for #1444 and #1449. Until those ship, the rules below describe the import.

## 1. Summary

The user uploads a statement file exported from their bank. The server parses it in memory and returns a preview. Each outgoing transaction becomes a candidate row, showing a suggested category and its duplicate status. The user reviews the rows and confirms the ones to keep. All confirmed rows then become ordinary expenses in a single transaction. Each imported expense keeps a hashed source key, so importing the same or an overlapping statement again adds nothing. The file itself is never stored.

Slices:

| Slice | Issue | Deliverable |
|---|---|---|
| BI1 | #669 | This document |
| BI2 | #670 | Parsers for the bank profiles in §2 |
| BI3 | #671 | `POST /api/budget/imports/preview` |
| BI4 | #672 | `POST /api/budget/imports` |
| BI5 | #673 | Category suggestions from earlier imports |
| BI6 | #674 | Import screen with row review |
| BI7 | #675 | E2E journey |
| BI8 | #676 | MCP tools and the in-app assistant |

## 2. Formats

The household uses **PKO BP, mBank, ING Bank Śląski, Alior Bank and Revolut** (owner, 2026-10-25; Alior added 2026-10-26, #712). None of these banks offers ISO 20022 CAMT.053 on personal accounts (PKO offers it only in iPKO biznes). All five export CSV. v1 therefore ships **CSV with one column profile per bank**.

- **CAMT.053 is deferred.** Add it as one more profile when a bank in use exports it. The parser contract in §2.2 already fits it.
- **MT940 is not supported.** Each bank above has a CSV alternative.

### 2.1 Bank profiles

Every row below was checked against a real export from the owner: `mbank` on 2026-10-25 (#670), the others on 2026-10-26 (#712). Only the structure was read; the fixtures reproduce each layout with synthetic data. Where a bank's documentation and its export disagree, the export wins.

| Profile | Encoding | Delimiter | Header detection | Date | Amount | Bank reference |
|---|---|---|---|---|---|---|
| `pko-bp` | UTF-8 (Windows-1250 accepted) | `;`, unquoted | `Data operacji;Data waluty;Typ transakcji;Kwota;Waluta;Saldo po transakcji;Opis transakcji;;;;` — the description spreads over unnamed `Key: value` columns | `YYYY-MM-DD` | `-12.34`, sign carries direction | None → fingerprint |
| `mbank` | Windows-1250 | `;` | "Elektroniczne zestawienie operacji": ~37 preamble lines (`#Klient`, `#Za okres:`, `#Waluta`, `#Numer rachunku`, turnover summary, opening balance), then `#Data księgowania;#Data operacji;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji;` | `YYYY-MM-DD`; period in preamble as `DD.MM.YYYY` | `-5 682,80`: comma decimal, space thousands separator, no currency (taken from `#Waluta`) | None → fingerprint |
| `ing` | UTF-8 (Windows-1250 accepted) | `;`, unquoted | ~18 preamble lines: `Wybrane rachunki:` then `<name> (PLN);;<account number>`, `Zakres dat:;YYYY-MM-DD - YYYY-MM-DD`; then `Data transakcji;Data księgowania;Dane kontrahenta;Tytuł;…;Nr transakcji;Kwota transakcji (waluta rachunku);Waluta;…;Bank;Saldo po transakcji;Waluta` | `YYYY-MM-DD` | `-12,34`, comma decimal | `Nr transakcji` (wrapped in apostrophes, which are dropped) |
| `revolut` | UTF-8 | `,` | English `Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance` or Polish `Rodzaj,Produkt,Data rozpoczęcia,Data zrealizowania,Opis,Kwota,Opłata,Waluta,State,Saldo` (completed = `COMPLETED` / `ZAKOŃCZONO`) | `YYYY-MM-DD HH:mm:ss` | `-12.34`; spent = `-(Amount) + Fee` | None → fingerprint |
| `alior` | UTF-8 (Windows-1250 accepted) | `;`, unquoted | One criteria line (`Kryteria transakcji: Okres: DD-MM-YYYY - DD-MM-YYYY;…`), then `Data transakcji;Data księgowania;Nazwa nadawcy;Nazwa odbiorcy;Szczegóły transakcji;Kwota operacji;Waluta operacji;Kwota w walucie rachunku;Waluta rachunku;…` | `DD-MM-YYYY` | `Kwota w walucie rachunku`, comma decimal; a foreign card payment is a candidate in the account currency | None → fingerprint; no account number in the file (§4.1) |

Profile detection is automatic. The parser looks for the header row of each profile within the first 60 lines. The user never picks a bank. No match, or more than one match, returns 422 "Unrecognised statement format". The server never guesses.

Encoding: try UTF-8 strictly first, with a BOM allowed. On invalid UTF-8, fall back to the profile's declared encoding. Revolut is UTF-8 only.

### 2.2 Parser output (BI2)

Pure application code with no I/O beyond the input stream. For each data row it produces either a transaction or an issue:

- **Transaction:** profile, bank account identifier (from the statement header or the account column when present), booking date, signed amount in account currency, currency, counterparty, title/description, bank reference (nullable), bank-side type (e.g. `Typ transakcji`, Revolut `Type`), state, and the source line number.
- **Issue:** line number plus a reason code (`InvalidDate`, `InvalidAmount`, `MissingColumn`, `UnsupportedEncoding`…). A malformed row is reported, never skipped silently, and never stops the rest of the file from parsing.

Account identifier, currency and statement period come from the preamble when the profile has one (mBank `#Numer rachunku`, `#Waluta`, `#Za okres:`). Data rows end at the first blank or `#`-prefixed line; footer lines such as mBank's `#Saldo końcowe` and legal note are not rows and are not issues.

Amounts are parsed with `decimal` using the profile's decimal and thousands separators (space or no-break space). Excess precision is an issue on that row, never rounded away (parent §4).

## 3. Which rows become candidates

A row is a **candidate** when all of these hold:

1. The amount is negative, i.e. money leaving the account.
2. The row is booked: Revolut `State = COMPLETED` (Polish export: `ZAKOŃCZONO`), and not an mBank or ING blocked-funds row (`blokada`).
3. It is not an own-account movement, whatever its currency. This is tested before the direction, so a transfer in is listed as a transfer. This covers Revolut `Type` of `EXCHANGE` or `TOPUP` and pocket transfers, each Polish bank's own-transfer type (`Przelew własny`, `Przelew na rachunek własny`; #670 confirms the exact strings), and credit-card repayments (mBank `RĘCZNA SPŁATA KARTY KREDYT.`, plus the automatic variant). A card repayment moves money to the card, so treating it as spending would count the card purchases twice. Where a bank has no own-transfer marker, the row stays a candidate and the user deselects it in the review.

Everything else is **listed as skipped** with its reason, so the user can see nothing was dropped: incoming money, refunds, pending rows and own transfers. The user cannot turn a skipped row into an expense; [planning.md](planning.md) §10 adds incoming money.

Two kinds of candidate are never ticked for the user:

- **Cash withdrawals** (`kind` is `Cash`), recognised by the bank's type of operation. Budget has no cash account, so the review warns that cash purchases entered by hand would count twice. They carry no merchant key: the text often names the shop that the machine stands in.
- **Rows in another currency**, such as Revolut's other pockets. They have `originalAmount` and `originalCurrency` and no `amount`: nothing is converted, and the user enters the amount in the Budget's currency. The description starts with the original one, e.g. `12.00 GBP`. Card payments made abroad on a PLN account are booked in PLN and are ordinary rows.

`hasOperationTypes` is false for Alior, whose export has no types of operation, and for ING, whose codes for cash and own transfers are not known yet. Their withdrawals and own transfers are ordinary rows, and the review says so. Bank fees and card payments are ordinary rows too.

## 4. Duplicate rule

### 4.1 Source key

Each candidate gets a server-computed **source key**:

- When a bank reference exists: `SHA-256(profile | bank account id | bank reference)`.
- Otherwise, the fingerprint `SHA-256(profile | bank account id | booking date | amount | normalised description | n)`. Here `n` is the 1-based occurrence of that exact tuple within the file, so two identical coffees on the same day stay two rows. For Revolut, the booking date includes the `Started Date` time, which makes `n` almost always 1.

Normalised description means: trim, collapse whitespace, upper-case invariant, and strip card-masking noise such as `Nr karty ****1234`. #670 holds the exact rules plus unit tests.

Only the hash is stored. Bank account numbers and bank references never reach the database in clear text.

A file that names no account (PKO BP's and Alior's exports do not) puts the importing person in its place. Otherwise two adults paying the same amount at the same shop on the same day would share a key in the household scope, and the second real expense could not be imported. The cost: a joint account exported by both spouses yields two keys per row, so the second import shows each row as `PossibleDuplicate` (§4.3) instead of `AlreadyImported`.

Accepted limitation: when a fingerprinted bank exports two files that split the same calendar day, `n` can differ between the files. Every bank in §2 exports whole days, so this does not happen in practice.

### 4.2 Uniqueness scope

The issue says "unique per budget account". This design narrows that to **unique per Budget and privacy scope**:

- A key imported into any household envelope is unique per Budget.
- A key imported into a personal envelope is unique per Budget and that envelope's owner.

Income and refunds follow the same scopes and are checked together with expenses: [planning.md](planning.md) §10.

Why: a single per-Budget key would let Bea's preview reveal that Alex already imported a row into his private envelope, which breaks parent §5 ("duplicate status must not escape"). The cost is that a joint-account row can deliberately be imported once as shared and once privately. That is the user's choice, as with manual entry.

Enforcement: a unique index on `(budget_id, scope, source_key)`, where `scope` is `household` or the owner `PersonId`.

### 4.3 What the preview shows per candidate

| Status | Meaning | Default selection |
|---|---|---|
| `New` | No match | Selected, except cash and a row in another currency (§3) |
| `AlreadyImported` | A non-void expense with the source key exists in the caller's visible scope for the chosen envelope | Not selectable |
| `VoidedEarlier` | No live expense with the source key in the chosen envelope's scope, and a void one in any scope the caller sees: the household (adults), their own or a managed member's. Never another adult's (#964) | Not selected; the user can tick it |
| `PossibleDuplicate` | No source-key match, but a visible non-void expense has the exact amount and an `OccurredOn` within two calendar days. This is the parent §6 rule **without the category term**. A candidate's category is only a suggestion (often `Other` on a first import) and can change per row, so matching on it would miss the manual entries this status exists to catch. For the same reason, changing a row's category never re-runs the check. Up to five matches are returned. | Not selected; the user can tick it ("Keep both") |

A duplicate check uses only the expenses the caller can see, as `GET /expenses` does. A row in another currency is not checked in the preview, because its amount is not comparable; the review checks it with `GET /expenses` once the user has entered the amount.

## 5. Mapping to expenses

The user chooses **a default target envelope per import**; each row can name another. Defaults are set once per import, and each row can override them:

| Expense field | Default | Per-row override |
|---|---|---|
| Envelope | Chosen for the import | Yes (#964). Each envelope gets its own access, payer and duplicate rules; the preview's duplicate status is for the import's envelope, and a hit in another scope rejects that row. |
| `Amount` | `abs(amount)` (Revolut: `abs(Amount) + Fee`) | No. The amount is what the bank says. Only a row in another currency takes the amount that the user enters; its source key still uses the bank's. |
| `OccurredOn` | Purchase date: the `DATA TRANSAKCJI: YYYY-MM-DD` in the mBank card-payment title when present, else the operation date (`#Data operacji`, ING `Data transakcji`, PKO `Data operacji`); Revolut: date part of `Started Date` | No |
| `Category` | BI5 suggestion if one exists, else the import default, else `Other` | Yes |
| `Description` | `counterparty — title`, or just the title when the counterparty is empty (mBank card payments), with bank padding and the `DATA TRANSAKCJI: …` suffix removed; normalised and truncated to `Expense.MaxDescriptionLength` (80). Example: `ALDI SP. Z O.O. /GLIWICE` | Yes |
| Funding source | Shared envelope: chosen per import (`Individual` or `HouseholdFunds`). Personal envelope: always `Individual` with the owner as payer (parent §4). | Yes, shared envelopes only |
| Payer | The importing actor | Yes, any eligible current adult |
| Participants | All current Owner/Adult members, as in manual entry | Yes |

The payer and participants rows, defaults and overrides alike, apply only to `Individual` funding. A `HouseholdFunds` expense has no payer and no shares (parent §4).

Every row is validated exactly like a manual expense: access, eligible payer and participants, money rules. One invalid row rejects the whole import with per-row errors, and nothing is written.

### 5.1 Category suggestions (BI5)

Store `(budget_id, scope, merchant_key) → category`, with the same scope as §4.2. That way a merchant learned from a private import is never suggested to another adult. `merchant_key` is the normalised counterparty or, when it is empty, the title up to the first `/` (mBank `KAUFLAND 6663      /GLIWICE` → `KAUFLAND 6663`). Store numbers in merchant names stay part of the key in v1. Each confirmed import upserts the rule for every imported row, so the user's latest choice wins. Suggestions are exact-match lookups only. Fuzzy and model-based matching belong to BI8.

The preview returns each candidate's `merchantKey` (normalised like the fingerprint description, at most 100 characters; `null` when the row names no merchant) next to `suggestedCategory`. The import row sends `merchantKey` back, and the server normalises it again before upserting `category_rules` (unique on `budget_id, import_scope, merchant_key`). The upsert runs under the import-scope lock, in the same transaction as the expenses. Within one import, the last row for a merchant wins. A replayed import learns nothing new. The merchant key is not part of the revision request, so it does not affect replay matching. The preview also returns `merchant`: the same text in the bank's spelling, without a card number and cut to 80 characters. The row sends it back to keep it on the expense ([planning.md](planning.md) §4), whatever its category, and that one is part of the request. The import screen (#674) sends `merchantKey` only for rows whose category is a deliberate choice: a suggestion the user kept, or a category they picked. A row left on the default `Other` teaches nothing, so it cannot overwrite a learned rule.

### 5.2 Import provenance

An import writes no receipt row. Each imported expense carries its `import_scope` and `import_source_key` as nullable columns on `expenses` (set together, enforced by `ck_expenses_import_source_complete`); the §4.2 unique index is `ux_expenses_import_source` on `(budget_id, import_scope, import_source_key)`, filtered to imported rows. Imports into one scope take a transaction-scoped advisory lock before the already-imported check, so two concurrent imports cannot race into the unique index. Replay of the whole import works through the revisions below (#672): a `statement_imports` table would hold nothing the revisions do not already record.

Each imported expense still writes its own revision 1. That revision cannot reuse the import's `ClientRequestId`: `ux_expense_revisions_request_identity` is unique per `(BudgetId, ActorPersonId, ClientRequestId)`, so a two-row import would collide. Revision 1 instead uses a per-row ID derived as UUIDv5(namespace = import `ClientRequestId`, name = `sourceKey`). It is deterministic on replay and unique within the import. Revision 1 records the operation `Import`, where a manual entry records `Create`, and the expense history names the bank statement as its source (BI4). Later corrections and voids work as they do today. A voided expense keeps its source key but no longer blocks it (#964): the row previews as `VoidedEarlier`, unticked, and can be imported again, into the same or another envelope. `ux_expenses_import_source` covers non-void expenses only.

## 6. API shape

Both routes sit under `/api/budget` and follow parent §8 conventions.

| Route | Body | Result |
|---|---|---|
| `POST /imports/preview` | `multipart/form-data`: `file`, `budgetAccountId` | Profile, statement period, candidates (row key, date, amount, description, merchant key and name, suggested category, status, kind, original amount and currency, matches), skipped rows with reasons, whether the bank names types of operation, parse issues. No side effects. |
| `POST /imports` | JSON: `clientRequestId`, `accountId`, selected rows (optional per-row `accountId`, `sourceKey`, `occurredOn`, `amount`, `description`, `category`, `merchant`, `fundingSource`, `paidByPersonId`, `participantIds`). The UI applies the §5 defaults; the server receives full rows. | `201 { expenseIds, created: true }`; a replay returns `200` with `created: false` |

Import rows are user-asserted facts, exactly like manual entries. The server does not re-check them against a file it no longer has. A `sourceKey` must be exactly 64 lowercase hex characters and must appear at most once in a request; otherwise the request is rejected with 400, with a per-row validation error naming each offending row. A repeated key would otherwise derive the same revision request ID (§5.2) and collide on both unique indexes. In a personal envelope, a forged key only weakens the owner's own duplicate protection. In a household envelope, it can pre-claim a key, so another adult's later import of that row shows `AlreadyImported` or fails with 409. This residual risk is accepted: that adult can already write to the same envelope, and the row can still be recorded manually.

Import replay follows parent §6, keyed on the per-row revision request IDs (§5.2): when every row's revision exists with the same normalised request, the original expense IDs are returned. When some exist or any differs, the request returns 409. A retry with a subset of the original rows returns those rows' expenses and creates nothing.

Race between preview and import: if a selected key was imported in the meantime, the whole import fails with a typed 409. The UI then offers a fresh preview (#672).

MCP and the assistant (BI8) call the same two handlers. The tool takes the file as **base64 of the raw bytes**, never as decoded text, and the server runs it through the same parser. An agent that decoded a Windows-1250 export as UTF-8 would already have replaced Polish characters with U+FFFD. The normalised descriptions, and with them the fingerprint source keys, would then differ between a UI upload and an MCP import of the same statement. Base64 adds about 33%, so at the default `Mcp:MaxRequestBytes` of 1 MiB the effective MCP file limit is about 750 KiB, below the 2 MiB in §8. BI8 defines the tool schema.

## 7. Privacy

- The file is parsed in memory from the request stream and discarded when the request ends. It is never written to disk, the database, object storage, the outbox or logs.
- The preview is not persisted. Each preview re-parses the uploaded file.
- Each imported expense stores only its expense fields (parent §8, and the merchant of [planning.md](planning.md) §4) plus the hashed source key, import ID and profile name. Counterparty account numbers, balances, card numbers and the bank's own categories are dropped.
- Logs and ProblemDetails may contain line numbers, profile names, counts and reason codes, but never row contents, amounts or account numbers.
- Import endpoints publish no integration events, consistent with parent §8.

## 8. Limits

| Limit | Value | Reason |
|---|---|---|
| File size | 2 MiB (MCP: about 750 KiB, §6) | Under the host's 5 MiB `MaxRequestBodySize`. A year of personal CSV is roughly 300 KiB. |
| Data rows per file | 1,000 | Covers several months of one account; a larger statement is split by date range |
| Cell length | 1,000 characters | A transfer title has at most 140 |
| Selected rows per import | 1,000 | Matches the file limit; one Budget transaction |
| Header search | First 60 lines | The mBank preamble alone is ~37 lines |

Breaking a limit is rejected with the limit named, and nothing is partially parsed or imported. The file-size limit is checked on the request (400). The row limit is only known while parsing, so the parser reports it as a 422 business-rule violation. Its `code` is `budget.statement_too_many_rows`, with `rowCount` (the data rows in the file, counted to the same end of data as §2.2) and `maxRows`, so a client can tell it from an unrecognised format. A cell over the length limit is a 422 too, and its message names the line. The import screen names the limit under the file field, before anything is uploaded.

## 9. Review screen

A statement can hold 1,000 rows, so the review must be usable without scrolling to its end.

- A bar stays at the foot of the screen with the number of selected rows, their sum and the only Import button. The sum is added in minor units and written with the Budget's currency. The bar counts every selected row and says how many of them the filter hides.
- Rows can be filtered to all, new or duplicates. `Duplicates` is every status other than `New`, so no row is under neither. After a refused import a `Rejected` filter is offered and chosen, so that a filter never hides a refused row.
- "Select all shown" ticks the shown rows with the status `New`. Under `Duplicates` it ticks the shown `PossibleDuplicate` and `VoidedEarlier` rows, because the person is looking at exactly those; ticking a possible duplicate is the "Keep both" of §4.3. Elsewhere those rows stay as the person left them. It never ticks cash or a row in another currency (§3). It is disabled once every row it would tick is ticked.
- A row in another currency can be ticked only while it has a valid amount, and after the check for a similar expense (§4.3) has answered or failed. A new amount or a new preview unticks it, and the check runs again.
- "Unselect all shown" clears every shown row. A single row can be ticked under any filter.
- A category can be set for the ticked rows that are shown; it counts as chosen by the person (§5.1).
- A new preview is brought into view, and a link before the rows moves the keyboard to the bar.
- Each envelope list, closed, also writes who sees the envelope, inside it or under it, because a long name cuts that off.
- Unreadable lines are grouped by their reason code (§2.2), neighbouring line numbers as a range.
- The filter is not kept in the URL: the review itself is not.

## 10. Access

Importing into an envelope requires the same permission as recording an expense in it (parent §5). Owner/Adult can import into shared envelopes. Anyone with write access to a personal envelope can import into it, which includes a Child for their own envelope. A Guest has no access. An envelope the caller cannot see returns 404.

## 11. Decisions

| # | Decision | Status |
|---|---|---|
| D1 | Banks: PKO BP, mBank, ING Bank Śląski, Revolut | Owner, 2026-10-25 |
| D2 | CSV profiles only in v1; CAMT.053 deferred; no MT940 | Owner, 2026-10-25 |
| D3 | Duplicate uniqueness per Budget and privacy scope (§4.2), not per envelope | Owner, 2026-10-25 |
| D4 | ATM withdrawals, incoming money, refunds and own transfers are skipped in v1 | Owner, 2026-10-25; replaced by [planning.md](planning.md) §10, except for own transfers |
| D5 | A voided imported expense can be imported again (replaces the 2026-10-25 decision) | Owner, #964 |
| D6 | Limits from §8 | Owner, 2026-10-25 |
