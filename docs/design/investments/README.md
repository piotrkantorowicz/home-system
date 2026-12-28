# Investments module — design and delivery plan

Status: **phase 1 approved 2026-10-11; phases 2 and 3 are outlines that need their own specs**

Epic: [#571 — Investments phase 1, net worth](https://github.com/piotrkantorowicz/home-system/issues/571)

Prepared: 2026-10-10

Related designs: [Household](../household/README.md), [Budget](../budget/README.md) (access model and money conventions reused here)

UI mockups (phase 1): [`phase-1-mockups.html`](phase-1-mockups.html) — open in a browser; example data. Same page published as a private artifact: <https://claude.ai/artifact/RU2c865DHigRitKHyPWWQQ>. Approved screens: Dashboard A, Wallet detail, Monthly check-in. Dashboard B is kept as the phase-2 allocation reference (§10).

## 1. Recommendation

Build a household-scoped Investments module that tracks every wallet the household holds and, in three phases, grows from a net-worth tracker into a portfolio and tax helper.

The first useful experience is: open Investments, record this month's balance for each wallet on one screen, and see total household net worth in PLN and how it changed since 1 January. Another adult's private wallet never appears in your totals, lists, or history.

Use the existing DDD + EF module pattern (Style 1), a dedicated PostgreSQL database, Household Contracts for identity and membership, existing UI primitives, and existing test infrastructure. Market data (NBP FX in phase 1, Stooq quotes in phase 2) lives inside the module. No broker SDK, API sync, new state library, or generic accounting engine.

## 2. Scope by phase

| Phase | Outcome | Detail |
|---|---|---|
| **1 — Net worth** | “How much do we have, where, and is it growing?” | Wallets, manual balance snapshots, NBP FX, net-worth dashboard and history, monthly check-in. Fully specified here (§3–§9). |
| **2 — Portfolio** | “What do I hold, what did it cost, how is it doing?” | Instruments, transactions, holdings, FIFO cost basis, unrealized P/L, Stooq prices, treasury-bond valuation, CSV import per institution. Outline in §10; own spec before implementation. |
| **3 — Tax** | “What do I declare for year X?” | Realized gains, dividends and withholding, PIT-38 / PIT-ZG summary, IKE/IKZE/PPK exclusion, IKZE limit tracker. Outline in §11; own spec before implementation. |

**Asset classes in scope:** stocks/ETFs, Polish treasury bonds, retirement wrappers (IKE, IKZE, PPK), savings/deposits/cash.

**Institutions in use:** XTB, Saxo, Bossa, mBank (eMakler and savings), PKO BP (treasury bonds), Allianz (PPK).

**Out of scope for all phases until requested:** crypto, real estate, broker/bank API sync, notifications, integration events, debt/liabilities. API sync is expected later; phase 2 leaves an `IImportSource` seam for it (§10), and nothing else is built for it now.

## 3. Phase 1 vocabulary

| Concept | Meaning |
|---|---|
| `Wallet` | One account at one institution. Name, institution, kind, currency, owner person, visibility, archived flag. |
| Institution | `XTB`, `Saxo`, `Bossa`, `mBank`, `PKO BP`, `Allianz`, `Other`. Display/grouping only; drives importer selection in phase 2. |
| Kind | `Brokerage`, `IKE`, `IKZE`, `PPK`, `TreasuryBonds`, `Savings`, `Cash`. Drives grouping now and tax treatment in phase 3. |
| `BalanceSnapshot` | A wallet's total value on one date, in the wallet's currency, with recorder and optional note. |
| Net worth | Sum over visible, non-archived wallets of each wallet's latest snapshot on or before the reference date, converted to PLN (§5). |
| Check-in | One screen that records a new balance for any subset of wallets on one date, in one request. |

## 4. Access, ownership, and membership

Resolve `HouseholdId`, actor `PersonId`, and role from the authenticated subject through `IHouseholdQueryService` on every request. Never trust actor fields from a request body. No household → setup-required state. Failed Household lookup → existing error path, no Investments data.

### Ownership and visibility

Every wallet has a **legal owner** (`OwnerPersonId`, required): accounts are always in one person's name, and IKE/IKZE/PPK are individual by law. A joint account picks one owner and is marked `Shared`.

Visibility is separate from ownership:

- `Shared` — visible to every current Owner/Adult of the household.
- `Private` — visible only to the owner, and to Owner/Adult members when the owner is a current managed member.

Owner and currency are immutable after creation. Name, institution and kind can be corrected by anyone who may write the wallet; a corrected kind regroups its whole history. The owner (or an adult managing a managed owner) may change visibility; privacy is the owner's decision. Changing visibility does not rewrite history; it changes who can read it from the next request.

A wallet with no balance, deposit or withdrawal can be deleted for good, which is how a wrong currency is corrected. The same people may delete it as may change its visibility: the owner, or an adult when the owner is a managed member. Anything recorded keeps the wallet; archive it instead.

A child creates only private wallets and cannot change a wallet to `Shared`. A wallet that a child shared before stays shared until the child, or an adult managing them, makes it private.

### Permission matrix

Follows the Budget-specific exception recorded in the Household design: shared financial data is Owner/Adult only.

| Resource/action | Owner / Adult | Child with login | Guest |
|---|---|---|---|
| Shared wallets, their snapshots, household net worth | Read/write | No access | No access |
| Own private wallets | Read/write | Read/write | No access |
| Wallets owned by a current managed member | Read/write | No access | No access |
| Another independent person's private wallet | No access | No access | No access |
| Create wallet | For self or a managed member | For self only, `Private` only | Not allowed |
| Change a wallet to `Shared` | Own or a managed member's | Not allowed | Not allowed |
| Delete an empty wallet | Own or a managed member's | Own | Not allowed |

Owner role does not unlock another adult's private wallet. Unknown role strings deny access.

Apply identical visibility rules before list filtering, counts, detail lookup, net-worth aggregation, history aggregation, and check-in validation. A hidden wallet's name, existence, value, or count must not leak through any response, including the check-in batch result. Invisible or outside-household IDs → 404. Visible resource with a disallowed action → 403.

### Scopes

- **Household** — all shared wallets plus the caller's own private wallets (and managed members' wallets). Labelled “Household net worth”.
- **Mine** — wallets the caller owns (plus managed members' wallets when explicitly filtered). Labelled “My net worth”.

Two adults therefore see different “Household” totals when either holds private wallets. That is intended; the UI never claims the household total is identical for everyone.

### Membership changes

Authorize from current membership on every request; no cached roster. A departed member's wallets drop out of household views and remain in the database, inaccessible through the household-scoped API. Remaining adults do not inherit them. Rejoining restores access under current rules. A member demoted to Child keeps their own wallets and loses shared ones; demoted to Guest loses all access. Linking a managed person to a real account preserves `PersonId`; delegated adult access ends when `IsManaged` becomes false. Household deletion: rows retained, inaccessible, no cascade — same as Budget §5.

## 5. Money, dates, and FX

### Money

Represent amounts with a module-local value object backed by `decimal`. Store balances as `numeric(18,2)`, FX rates as `numeric(18,6)`. API money fields are decimal strings (`"12450.10"`), documented as strings in OpenAPI. At most two fractional digits, no exponent, maximum `9999999999.99`. Reject excess precision; never round silently. Balances may be zero, never negative (no liabilities in scope).

Wallet currencies: `PLN`, `EUR`, `USD`. Reporting currency: PLN, fixed. Adding a currency is a code change to the allowed list plus the FX fetch list.

The browser keeps input as text, accepts the active locale's decimal separator, and normalizes to the API format. The server computes all totals and conversions.

### Dates

`AsOf` is a `DateOnly` (`YYYY-MM-DD`). Future dates are rejected. Timestamps (`RecordedAt`, `UpdatedAt`) come from `TimeProvider` as UTC instants. The UI defaults the date to the user's local today.

### FX conversion

- Source: NBP table A mid rates (`https://api.nbp.pl/api/exchangerates/rates/a/{code}/{from}/{to}/`).
- Rate for a date D: the most recent published rate with `EffectiveDate <= D`. Weekends and holidays fall back to the prior business day.
- PLN wallets need no rate.
- Responses that convert foreign amounts include the rate, its effective date, and the NBP table number used.
- If no rate exists on or before D for a needed currency, that wallet is returned with `rateMissing: true`, contributes nothing to the PLN total, and the response sets a top-level `incomplete: true`. Never guess or reuse a later rate.

Phase 3 needs D-1 rates for tax; storing every published rate makes that a query, not new infrastructure.

## 6. Architecture

### Module layout

Standard Style-1 module: `Investments.Domain`, `.Application`, `.Contracts`, `.Infrastructure`, `.Api`, `.UnitTests`, `.IntegrationTests` under `src/Modules/Investments/`. Own database `investments`, Compose profile `investments`, host port `5436`. Own migrations, connection string, host registration, and E2E stack wiring, mirroring Budget §8.

`Investments.Contracts` stays empty in phase 1. No integration events are published (no consumer). Contracts must never expose private wallet data speculatively.

### Aggregates and tables

| Root/table | Responsibility |
|---|---|
| `Wallet` / `wallets` | Household, owner, owner name snapshot, name, institution, kind, currency, visibility, archived flag, `xmin` concurrency token. |
| `BalanceSnapshot` / `balance_snapshots` | Wallet, household (denormalized, composite FK), `AsOf`, amount, note, recorder + name snapshot, recorded/updated timestamps. Unique `(wallet_id, as_of)`. |
| `FxRate` / `fx_rates` | Currency, effective date, mid rate, NBP table number. Unique `(currency, effective_date)`. Reference data, not household-scoped. |

Snapshots are a separate aggregate so a wallet never loads its history. Typed IDs, `Guid.CreateVersion7()`, private setters, named methods (`Rename`, `CorrectDetails`, `ChangeVisibility`, `Archive`, `Restore`, `BalanceSnapshot.Correct`, `Contribution.Correct`), `TimeProvider`, `ct` everywhere.

Database constraints: non-negative amounts, unique keys above, enum check constraints, composite FK `(wallet_id, household_id)` so a snapshot can never point at another household's wallet.

Indexes: wallets by `(household_id, owner_person_id)`; snapshots by `(wallet_id, as_of desc)`; FX by `(currency, effective_date desc)`.

### Writes

- Snapshot write is an **upsert keyed by `(wallet, AsOf)`**: same date replaces the amount, and the note only when one is sent (an omitted note is kept, `""` clears it), updates `UpdatedAt`. This makes retries idempotent without a request-ID table.
- Snapshots on archived wallets: corrections and deletes allowed, new dates rejected (matches Budget's archive semantics).
- Check-in batch: one transaction; every entry validated (visibility, archive state, precision, date) before any write. Any invalid entry → 422 listing the failing entries by the wallet IDs the caller sent; nothing is saved.
- Wallet and contribution edits use the `xmin` token; stale edit → typed 409.
- Deleting a wallet and recording in it can race. The foreign key decides, and the loser gets a 409: no orphan rows.

### Reads

Read DbContext with `AsNoTracking()` + projections. Net worth and month-end history are computed on read: for each visible wallet, latest snapshot `<= D` joined to the applicable rate. History returns one point per month end in `[from, to]`, plus `asOf` for the current month. Expected size (≈10 wallets × ≈120 months) makes this trivial; materialize only on measured need.

### NBP FX worker

- `NbpFxWorker : BackgroundService`, following `RetryDeliveryWorker` / `DietReminderTickService`. Runs daily after 12:30 Europe/Warsaw (NBP publishes table A ~11:45–12:15). Fetches the gap from the last stored date to today for each non-PLN currency, upserts.
- On-demand backfill: when a snapshot or check-in introduces a foreign-currency date earlier than the oldest stored rate, the command fetches the missing range (≤367 days per NBP request; loop if longer). Failure does not fail the write; the read side shows `rateMissing` until the worker or a retry fills it.
- `INbpClient`: typed `HttpClient`, one implementation. Exists so integration tests can fake NBP. 10-second timeout, no retry policy: the next worker run is the retry.

## 7. API (`/api/investments`)

All routes require authentication; handlers enforce access. Typed results, operation names, ProblemDetails, generated OpenAPI types (`npm run generate:api:investments`).

| Route | Purpose |
|---|---|
| `GET /wallets?includeArchived=` | Visible wallets with latest snapshot, its PLN value, staleness, permitted actions. |
| `POST /wallets` | Create. Body: name, institution, kind, currency, ownerPersonId (self or managed member), visibility. |
| `PUT /wallets/{id}` | Rename, change visibility and/or correct institution and kind (left out = unchanged); expected concurrency token. A name that the caller already sees on another one, archived included, is a 422 (`investments.duplicate_wallet_name`); case and outer spaces do not count. A clash with a hidden one is allowed, so it does not leak. |
| `DELETE /wallets/{id}` | Delete an empty wallet. 403 without the right, 422 (`investments.wallet_not_empty`) with anything recorded. |
| `POST /wallets/{id}/archive`, `POST /wallets/{id}/restore` | Archive/restore. |
| `GET /wallets/{id}` | Detail incl. latest balance and conversion. |
| `GET /wallets/{id}/snapshots` | Paged history, newest first, each with PLN value and rate used. |
| `PUT /wallets/{id}/snapshots/{asOf}` | Upsert one snapshot. |
| `DELETE /wallets/{id}/snapshots/{asOf}` | Remove one snapshot. |
| `GET /wallets/{id}/contributions` | Paged deposits and withdrawals, newest first (§14). |
| `POST /wallets/{id}/contributions` | Record one: `{ clientRequestId, date, direction: Deposit\|Withdrawal, amount, note? }`. The same id with the same data returns the saved entry (200); with different data 409 (§14). |
| `PUT /wallets/{id}/contributions/{contributionId}` | Correct one: `{ date, direction, amount, note?, version }`. An omitted note is kept, `""` clears it. |
| `DELETE /wallets/{id}/contributions/{contributionId}` | Remove one. |
| `PUT /snapshots` | Check-in batch: `{ asOf, entries: [{ walletId, amount, note? }] }`. All or nothing. |
| `GET /net-worth?asOf=&scope=household\|mine` | Total PLN, breakdown by kind, by owner, by wallet; `incomplete` flag; rates used; invested and gain per wallet and in total (§14). |
| `GET /net-worth/history?from=&to=&scope=` | Month-end series in PLN; each point carries `incomplete` and `invested` (§14). Range capped at 10 years. |

Status codes: 400 invalid input, 403 disallowed action on a visible resource, 404 invisible/unknown, 409 stale concurrency token, 422 domain violation (future date, archived wallet, precision). List endpoints use `PagedList<T>`, page size cap 100, stable ordering.

## 8. UI

Module `src/ui/src/modules/investments/`, registered in the module registry with routes `/investments`, `/investments/wallets/:id`, `/investments/check-in`. English and Polish strings; a single active language per the redesign rule. Built on existing redesign tokens and primitives. Reference: [`phase-1-mockups.html`](phase-1-mockups.html). The mockup shows layout and behaviour; production code uses existing UI primitives and tokens rather than copying its CSS.

- **Dashboard** (mockup “Dashboard A”, approved). Household/Mine scope toggle; net worth total; a 6M / 1Y / All range toggle (`?range=`, 1Y by default) over the line chart; change since the start of the chosen range (amount and percent), hidden when 6M or 1Y starts before the first balance; breakdown by kind (stacked bar + legend); wallets table grouped by kind, showing owner, private chip, native and PLN values, change since the previous balance, labelled “vs previous balance” (blank without one), last balance date. “Update balances” (outlined) → check-in; the one filled button is “Add wallet”.
- **Stale flag:** wallet whose latest snapshot is older than 45 days shows “Updated N days ago” in warning style. Constant in code; not configurable.
- **Incomplete flag:** when `incomplete` is true, the total shows a warning naming the wallets without a rate.
- **Wallet detail:** native-currency balance first, PLN second with the NBP rate and table number; inline “Record balance” form (date, amount, note; same date replaces); history table with change vs previous and PLN at that date's rate; Edit / Archive, and Delete while the wallet is empty. Each balance has an edit action (amount and note, filled in; the date is fixed), and each deposit or withdrawal one for date, direction, amount and note.
- **Monthly check-in** (approved for phase 1): one date for the batch; one row per active visible wallet with the last balance before the chosen date; a balance already saved for that date is named before it is replaced, and Save waits until that is known; an optional note (untouched keeps the saved one, emptied clears it); empty input means “skip”; live change per row; Save button labelled with the count; single batch request.
- **Add/edit wallet:** form with name, institution, kind, currency, owner (self or managed members), visibility. Owner and currency read-only after creation.
- Empty state: no wallets → explains what a wallet is and offers “Add wallet”.

## 9. Testing

Per `docs/rules/backend-testing-standards.md` and `docs/rules/frontend-testing.md`.

- **Unit (domain/application):** wallet creation rules (owner allowed for actor, currency immutability); visibility change permissions; snapshot validation (precision, non-negative, no future date, archived wallet); net-worth calculation (latest snapshot ≤ D, rate fallback to prior business day, missing rate → incomplete, archived wallets excluded); month-end series boundaries.
- **Integration (Testcontainers):** full permission matrix per role; private wallet absent from list, detail (404), net worth, history, and check-in; snapshot upsert idempotency; check-in atomicity (one invalid entry → nothing saved); composite FK rejects cross-household snapshot; concurrency 409; FX backfill and missing-rate behaviour with a fake `INbpClient`.
- **Vitest:** PL/EN decimal input normalization; stale chip threshold; check-in row change computation and Save button count; incomplete warning rendering.
- **E2E (Playwright):** create wallet → record balance → check-in two wallets → dashboard total and history reflect them. Second user does not see the first user's private wallet.

## 10. Phase 2 outline — Portfolio (needs own spec)

- `Instrument` reference data: ticker, ISIN, exchange, currency, Stooq symbol, manual-price flag.
- `Transaction` per wallet: `Buy`, `Sell`, `Dividend`, `Interest`, `Fee`, `Tax`, `Deposit`, `Withdrawal`, `FxConversion`. Corrections append revisions (Budget §4 pattern).
- Wallet `ValuationMode`: `Snapshot` (phase 1 behaviour) or `Transactions`. Switching is one-way, from an opening position, and keeps phase-1 history valid. Net worth uses derived value for transaction-mode wallets.
- Holdings, FIFO lots, cost basis, unrealized P/L computed from transactions; never stored as source of truth.
- `StooqQuoteWorker` daily; manual price override per instrument when Stooq lacks the symbol.
- Treasury-bond valuation engine (EDO, COI, ROR and other series): per-series terms (first-period rate, margin over CPI or reference rate, capitalisation, early-redemption fee); CPI entered manually or fetched from GUS. Pure function, exhaustive unit tests.
- CSV import: upload → preview → map → confirm; stable source-row identity makes re-import idempotent; one PR per institution, ordered XTB, mBank, Bossa, Saxo, PKO BP bonds. Allianz PPK stays snapshot-only unless a usable export exists. Parsers implement `IImportSource` so a future API sync produces the same source rows.
- Dashboard B (allocation first) from the mockup becomes useful here as an allocation tab.

## 11. Phase 3 outline — Tax (needs own spec)

- Realized gains per tax year: FIFO matching, each leg in PLN at the NBP rate from the business day before the transaction, fees as costs.
- Dividends and interest: gross, foreign withholding, Polish top-up to 19%.
- PIT-38 and PIT-ZG (per country) summaries. IKE, IKZE, and PPK wallets excluded automatically by kind.
- IKZE contribution tracker against the yearly limit; the limit is entered per year, not hard-coded.
- Read-only report; no e-filing.

## 12. Phase 1 delivery — one PR each

Delivered through the epic lane `epic/571-investments-phase-1-net-worth`. This document and the mockup ship first in #572.

| # | Slice | Acceptance |
|---|---|---|
| I1 ([#573](https://github.com/piotrkantorowicz/home-system/issues/573)) | Module skeleton | Projects, solution entries, DB + Compose profile `investments` on port 5436, initial migration, host registration, auth-protected empty route group, E2E stack starts the profile, verify script covers the module, `generate:api:investments` npm script added. |
| I2 ([#574](https://github.com/piotrkantorowicz/home-system/issues/574)) | Wallets | Create/list/detail/rename/visibility/archive/restore; permission matrix enforced and integration-tested; UI wallet list, add/edit form, empty state. |
| I3 ([#575](https://github.com/piotrkantorowicz/home-system/issues/575)) | Balance snapshots | Upsert/delete by date, paged history; wallet detail page with record form and history (PLN column may show “—” until I4). |
| I4 ([#576](https://github.com/piotrkantorowicz/home-system/issues/576)) | NBP FX | `fx_rates`, `INbpClient`, `NbpFxWorker`, on-demand backfill, rate selection rule, `rateMissing`; PLN values appear in detail and list. |
| I5 ([#577](https://github.com/piotrkantorowicz/home-system/issues/577)) | Net worth dashboard | `GET /net-worth` and `/history`; dashboard with scope toggle, total, change since 1 Jan, chart, kind breakdown, wallets table, stale and incomplete flags. |
| I6 ([#578](https://github.com/piotrkantorowicz/home-system/issues/578)) | Monthly check-in | `PUT /snapshots` all-or-nothing; check-in screen; E2E happy path. |

## 13. Decisions

| Date | Decision |
|---|---|
| 2026-10-10 | Scope: net worth → portfolio → tax, phased; household-scoped like Budget. |
| 2026-10-10 | Data entry: manual + CSV import; API sync deferred, seam only. |
| 2026-10-10 | Assets: stocks/ETFs, treasury bonds, IKE/IKZE/PPK, savings/cash. Crypto and real estate out. |
| 2026-10-10 | Prices: Stooq daily quotes + NBP FX, manual override per instrument. |
| 2026-10-10 | Architecture: new `Investments` module, DDD + EF, market data inside the module. |
| 2026-10-10 | Every wallet has a legal owner; visibility Shared/Private is separate and owner-changeable. No workspace/initialize step; reporting currency PLN fixed. |
| 2026-10-10 | UI: Dashboard A (timeline first); monthly check-in included in phase 1. |
| 2026-11-02 | Invested capital (§14): a per-wallet deposit/withdrawal ledger pulled forward from phase 2, ahead of full transactions (epic #793). |
| 2026-12-28 | Corrections (#995): balances, deposits and withdrawals are edited in place, also in archived wallets; institution and kind of a wallet can be corrected, owner and currency cannot; an empty wallet can be deleted by those who may change its visibility. |

## 14. Invested capital

Balances alone cannot tell growth from top-ups. A **contribution** records money put into (`Deposit`) or taken out of (`Withdrawal`) a wallet; their net sum on or before a date is the wallet's **invested capital**, and balance − invested is its **gain**.

- `Contribution` is its own aggregate (table `contributions`): wallet, household (composite FK as for snapshots), date, direction, amount in the wallet's currency (> 0, two decimals), optional note ≤ 200, recorded-by snapshot. Several per date are allowed, so the amount and date cannot tell a retry from a second entry: every submission carries a required `clientRequestId`, unique per household and person. A retry returns the saved entry even once the wallet is archived; an entry deleted since then is recorded again. Entries older than the id have none. An entry can be corrected (date, direction, amount, note), also in an archived wallet, under the same rules as a new one. It keeps a hash of what was first submitted (never the earlier note), so a late retry returns the corrected entry and never records a second one.
- Date rules match snapshots: not in the future, not before 2002-01-02. An archived wallet takes no new entries; correcting and deleting stay allowed. Access is the snapshot permission matrix; invisible wallets are 404.
- Net worth (#795): invested and gain per wallet and in total. Net contributions are converted to PLN at the reference date's NBP rate — the same rate as the balance — so gain is measured in the wallet's currency and excludes currency moves. A wallet with no contributions has `invested: null` and is left out of the gain instead of counting its whole balance as profit. 
- A balance is the end of its day. A deposit or withdrawal dated the same day is inside it; a later one (up to the reference date) makes the balance outdated (`balanceOutdated: true`): the wallet has no `gainPln`, and the UI asks for a new balance instead of showing a false gain or loss.
- Total invested and gain cover the same wallets: those with contributions, a balance that is not outdated, and a rate. The dashboard names the wallets left out. The history's invested line is not filtered by outdated balances.
- Change since the previous balance (`changeSincePrevious` per wallet, `change` per history row) is balance − previous balance − net contributions dated after the previous balance up to and including the later one, in the wallet's currency. The percentage is that over the previous balance (none from zero). The net-worth range change and the check-in preview still include deposits, and are labelled so.
- Phase 2 `Deposit` / `Withdrawal` transactions (§10) replace this ledger for transaction-mode wallets; snapshot-mode wallets keep it.
