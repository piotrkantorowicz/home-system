# Household module — design & delivery plan

Status: **accepted — phase 1 and phase 2 delivered**
Owner: Piotr Kantorowicz
Last updated: 2026-10-02

---

## 1. Problem

Original problem before phases 1 and 2: the app was single-user. Every DietPlanner aggregate was keyed by a raw
Authentik subject string (`string UserId`). There was no concept of a shared home,
no user registry (so no display names / avatars), and nothing could be shared
between people who live together.

The goal is to turn the app into a **home system**: a household groups the people
who live together, and shared resources (shopping list, meal plan, calendar,
later a budget) belong to the household rather than to one person. Body-centric
and private data (weight, water, diet goals, what you actually ate) stays
personal.

## 2. Scope decision — no IAM module

Authentik is the identity provider. It owns authentication, credentials, OIDC,
MFA and user lifecycle. We do **not** build an IAM module.

We do need a thin **Person registry** — a local mirror of the humans in the
system — to provide display names, avatars, a "who did this" anchor, and a home
for managed members (children with no login). That registry is small and lives
**inside the `Household` module**. `Person` and `Household` are one bounded
context: "who are the people in this home and how are they grouped".

If, later, multiple modules need person data independent of households and person
concerns grow, `Person` can be extracted into its own `Identity` module. Not now.

## 3. Core concepts

| Concept | Meaning |
|---|---|
| **Person** | A human. May be linked to an Authentik account (`AuthSubject`) or *managed* (no login — e.g. a child). Carries `DisplayName`, `Email`, `AvatarUrl`. |
| **Household** | The sharing boundary. Has a name and one or more members. |
| **HouseholdMember** | A `Person` in a `Household` with a `Role`. |
| **HouseholdInvitation** | A pending membership, addressed by email, by a known `Person`, or both. No email is ever sent — invitations are in-app only. Signing in never resolves it — the invitee must explicitly accept or decline (#251). |

### Roles

`Owner` · `Adult` · `Child` · `Guest` — enforced, not cosmetic.

| Capability | Owner | Adult | Child | Guest |
|---|---|---|---|---|
| Invite / remove members, change roles, convert to account, rename / delete household | ✅ | — | — | — |
| Add or rename a managed member | ✅ | ✅ | — | — |
| Set an email for a new managed member (prepares account linking) | ✅ | — | — | — |
| Read shared resources (list, plan, calendar) | ✅ | ✅ | ✅ | ✅ |
| Write shared resources | ✅ | ✅ | — | — |
| Write own personal resources | ✅ | ✅ | ✅ | — |
| Have personal resources managed *for* them by an adult | ✅ | ✅ | ✅ | — |

Budget exception (approved 2026-09-29): shared financial data is visible only to
Owner/Adult. A Child sees only their own personal Budget data; Guest has no Budget
access. See [Budget permissions](../budget/README.md#5-access-and-membership-lifecycle).
This is accepted design; enforcement ships with the Budget module.

At least one `Owner` must exist in a household at all times.

## 4. Key decisions (locked)

1. **One household per person in v1.** Modelled as a `household_members` join
   table, but "a person has at most one active membership" is enforced as a
   *domain invariant*, not a database constraint — so multi-household can be
   unlocked later without a schema change. See §9 for when that day comes.
2. **Managed members ship in v1.** An owner/adult creates a `Person`
   (`IsManaged = true`, `AuthSubject = null`) and can log personal data for them.
3. **No email invitations.** Invitations are in-app only — the owner tells the
   invitee to sign in. This is the final design, not a v1 stop-gap: email
   invites (#231) and the Authentik user picker (#232) were dropped in phase 2. Signing in alone never joins them to the household:
   the invitee reviews the invitation on their own "Invitations for you" panel
   and explicitly accepts or declines it (#251) — a silent auto-add on login
   would grant household access (and visibility into shared resources) without
   consent.
4. **Module name is `Household`.** `Family` / "family member" survives only as a
   UI label where it reads warmer. Code, module, tables, contracts, events all
   use `Household`.
5. **Personal data keys on `PersonId`, not the Authentik `sub`.** This makes
   "managed member → real login account" a one-field pointer swap with zero
   history migration. The DietPlanner backfill maps `sub → PersonId` on personal
   tables.

   **One exception: preferences key on the `sub`** (language, theme, palette, units, week start, thousands separator).
   They are settings of a login, not data about a person: they must exist before there is a person or a household, a
   managed member has none, and they follow the login when it takes over a managed profile (§5, *Preferences*). The
   rule stays for all other personal data.
6. **Persistence style 1 (DDD + EF Core).** Real invariants (last-owner rule,
   single active membership, invitation state machine, unique linkage), reads
   beyond key-by-userid, and it is foundational — retrofitting invariants later
   is the expensive path.

## 5. Backend shape (`src/Modules/Household`)

Style-1 DDD module, own PostgreSQL database, own EF migrations, own outbox.

```
Household.Domain/
  Aggregates/
    Household.cs                 # root; owns _members
    Person.cs                    # root
    HouseholdInvitation.cs       # root
    UserPreferences.cs           # root, one per account (Preferences below)
  Entities/
    HouseholdMember.cs           # internal, child of Household
  ValueObjects/
    HouseholdId, PersonId, HouseholdMemberId, HouseholdInvitationId, UserPreferencesId
    HouseholdRole (enum-like), InvitationStatus, PersonEmail
  Events/
    HouseholdCreatedDomainEvent
    MemberJoinedHouseholdDomainEvent
    MemberLeftHouseholdDomainEvent
    MemberRoleChangedDomainEvent
    PersonLinkedToAccountDomainEvent
  Abstractions/
    IHouseholdRepository, IPersonRepository, IHouseholdInvitationRepository
    IHouseholdUnitOfWork   # module-scoped — never the global IUnitOfWork

Household.Application/
  Commands/
    CreateHousehold, RenameHousehold, DeleteHousehold
    CreateManagedMember, RenameManagedMember
    InvitePersonByEmail, RevokeInvitation, AcceptInvitation, DeclineInvitation
    SyncCurrentPerson                      # login-time person upsert
    RemoveMember, ChangeMemberRole, LeaveHousehold
    ConvertManagedMemberToAccount           # creates pending link or takeover request
    AcceptProfileTakeover, DeclineProfileTakeover
  Queries/
    GetMyHousehold            -> MyHouseholdDto (household + my role + members)
    ListHouseholdMembers      -> MemberDto[]
    ListPendingInvitations    -> InvitationDto[]
    ListMyTakeoverRequests    -> TakeoverRequestDto[]
  EventHandlers/
    *DomainEventHandler -> map to integration events, publish via IIntegrationEventBus

Household.Contracts/
  Interfaces/
    IHouseholdQueryService     # GetHouseholdContextForUserAsync(authSubject) -> HouseholdContext?
                              # GetAuthSubjectForPersonAsync(personId) -> string?
  Events/
    HouseholdCreatedIntegrationEvent
    MemberJoinedHouseholdIntegrationEvent
    MemberLeftHouseholdIntegrationEvent
    MemberRoleChangedIntegrationEvent
    HouseholdInvitationReceivedIntegrationEvent   # these three are consumed by Notifications
    HouseholdInvitationAcceptedIntegrationEvent
    HouseholdInvitationDeclinedIntegrationEvent

Household.Infrastructure/
  Persistence/ (HouseholdDbContext, configurations, repositories, migrations)
  Query/       (HouseholdQueryService : IHouseholdQueryService — AsNoTracking projections)
  DependencyInjection.cs  (AddCqrsHandlers + AddOutbox<HouseholdDbContext> + module-scoped IHouseholdUnitOfWork)

Household.Api/
  HouseholdEndpoints.cs
  PersonEndpoints.cs
  DependencyInjection.cs        # AddHouseholdModule() + MapHouseholdEndpoints()
```

> **Multi-module note.** `Household` is the second Style-1 (EF) module. The shared
> CQRS + messaging infra was adjusted for that in #234 — the host registers the
> dispatcher chain once via `AddCqrsDispatchers()`, modules only call
> `AddCqrsHandlers()`, and `Household` exposes `IHouseholdUnitOfWork` rather than
> rebinding the global `IUnitOfWork`.

### Invitation resolution — explicit consent (#251)

1. An owner issues an invitation with `InvitePersonByEmail(householdId, email, role)`.
   If a `Person` with that email already exists, the invitation also carries their
   `PersonId` (a bonus for accept-by-id, not a fast path to membership). People
   cannot be looked up or added by id. This only ever creates
   `HouseholdInvitation { Pending, ExpiresAt = +30d }` — never immediate membership.
2. The login flow calls `POST /api/persons/me/sync`, dispatched to
   `SyncCurrentPersonCommand`, which
   upserts the `Person` by `AuthSubject` and offers a new account the managed person
   with its email. An email counts only when the token says `email_verified`; without that the
   `Person` has none, and a managed person is not offered later either: that happens only at the
   first sign-in, or when the owner enters the email again. It does **not** touch invitations — signing in is not consent.
3. The invitee sees their pending invitations (`GET /api/households/invitations/mine`,
   matched by `TargetPersonId` or `Email`) and explicitly calls
   `AcceptInvitationCommand` or `DeclineInvitationCommand`. Accepting adds the
   membership, marks the invitation `Accepted`, and raises
   `MemberJoinedHouseholdDomainEvent`; declining marks it `Declined` with no
   membership change.
4. The frontend shows a one-time "You've joined the _Kowalski_ household" toast
   right after a successful accept.

### Managed member → real account

`ConvertManagedMemberToAccount(personId, email)` sets a pending link on the
`Person`. On that person's first login, `SyncCurrentPerson` registers a `Person` for the
account, finds the managed unlinked one by email and sets its `TakeoverAccountId`. Signing in
is not consent: the profile moves only when the account accepts (`AcceptProfileTakeover`).
All personal data — keyed by the managed `PersonId` — is untouched.

- An email that another managed `Person` has, or more than one account, is refused
  (`household.email_in_use`). Creating a managed member with an email that anybody has is refused too.
- **Somebody who signed in too early (#1241)** is asked in the same way: when one account has the email and
  was never in a household, the conversion itself sets `TakeoverAccountId`.
- Only the account in `TakeoverAccountId` can accept. `Person.TakeOverWith` then moves the `AuthSubject`. The
  account's own person stays behind without login, email, avatar and real name. A new login with the same email does not
  get the profile meanwhile.
- An account that is or was in a household is refused (`household.account_cannot_take_over`), because
  personal data under its `PersonId` would be cut off. `Person.HasJoinedHousehold` records this; for
  everybody from before that column it is true, since nobody knows who had left one.
- Declining, or joining a household first, drops the email as well. If it stayed, the next new login
  with it would be offered the profile.
- Accepting revokes the household's own pending invitations to that account. Those of other households
  follow the login to the profile.
- Two changes to one person at the same time, or two removals of a member or a household: the first one is
  saved, the other gets `household.changed_meanwhile` (`Person.Version`, PostgreSQL's `xmin`). A first
  sign-in tries once more instead. Whatever decides which person an account signs in as, or whether it has a household, also takes
  the lock of that account first. A conversion that waited for it looks up the membership again: if the member
  was removed meanwhile, it gets `household.member_not_found`.
- Going back to a version without `has_joined_household`: set it to `true` for everybody before the newer
  version runs again. The older one leaves it `false` for people who join a household meanwhile.
- The first sign-in looks only at managed, unlinked persons who are in a household, so an account that gets the
  same email later does not hide the managed one.
- Once they have accepted, another conversion is refused (`household.already_has_account`).
- Until they accept, the owner can send another email, which replaces the first one.
  The member list returns it as `pendingEmail`, to owners only.
- Removing the member or deleting the household drops the email: the profile is given up,
  so no later sign-in may take it over. A managed person without a household never counts as having an
  address: not for a first sign-in, not for an invitation, and not when somebody else needs it.

### Preferences

`user_preferences` holds how one account wants the app to look and count, keyed by the Authentik `sub` (decision 5).

- `GET /api/persons/me/preferences` returns every field, `null` where the account has not chosen. `PATCH` saves the fields
  that are sent and returns all of them; with `fillOnly` it writes only the fields that are not chosen yet. The account is
  the one in the token.
- An unknown value is refused with the name of its field. A stored value that the app no longer offers reads as `null`.
- Two devices that change different settings both keep theirs; for the same setting the last save wins.
- The browser keeps a copy, so the app looks right before the answer arrives and works without a connection. A change that
  could not be sent wins over the account until it is sent.
- A language taken from the browser is not saved. It is saved once the person picks one, the one already on screen included.
- The first device that opens the app with settings of its own sets the account's. Another one takes the account's and shows
  once what differs, with a button that saves its own instead. A different account on the same browser inherits nothing.
- Leaving or deleting a household changes nothing here.

### Host wiring

- `AddHouseholdModule(configuration)` in `HomeSystem.REST`.
- A `ClaimsTransformation` (or middleware) resolves the caller's household via
  `IHouseholdQueryService` and adds `household_id`, `person_id`, `household_role`
  claims. Endpoints read them the way they read `NameIdentifier` today. Claims with these
  names in a token are dropped: the database is their only source.
- New Postgres database + docker-compose profile `household` (port 5434).

## 6. Shared vs personal resources

Rule of thumb: **shared if it is household logistics; personal if it is about one
body or one person's private money.**

**How sharing is scoped.** DietPlanner tables carry **no `household_id`
column.** Rows stay keyed by their owner (`PersonId`, or the creator's auth
subject for the library). On each request DietPlanner resolves the caller's
household through `IHouseholdQueryService` (`HouseholdRosterProvider`) and
widens the query to the members' ids. Membership changes therefore need no
data migration, and a failed lookup fails closed — only a confirmed "no
household" falls back to the caller alone.

| Resource | Scope | Notes |
|---|---|---|
| Shopping list | Household | members' entries; duplicate entries avoided by the live shared view |
| Meal plan / calendar | Household | the entry's `PersonId` is the assignee (no extra column); read any member's plan, plan per role rules below |
| Recipes, Products (library) | per-item `Visibility` | see *Library visibility* below |
| Budget / expenses (planned) | Household or personal envelope | Shared: Owner/Adult only; Child: own data only; Guest: none. Adults may manage personal data for managed members only. Payer and recorder remain distinct. |
| Weight entries | Personal | per body; adult may log for a managed member |
| Water intake | Personal | per body |
| Diet goals, profile (age / activity / TDEE) | Personal | per body |
| Meal actuals / consumption log | Personal | what *this* person actually ate |
| Notification preferences | Personal | already is |

### Meal plan rules (#229)

- Any member reads another member's plan and meal schedule
  (`?personId=`; outside the household → 403).
- Planning (create / edit / delete a meal): Owner / Adult for anyone in the
  household, Child for themselves, Guest for no one.
- Logging meal actuals (complete / override / reset / bulk-complete): the
  person themselves, or an Owner / Adult for a **managed** member.
- Updating the meal schedule (slots): same rule — the person themselves, or an
  Owner / Adult for a **managed** member. Reading it follows the first bullet.
- An entry outside the caller's household → 404; inside but not allowed → 403.

### Library visibility (#230)

Recipes and products carry `Visibility { Private, Household, Public }`,
default `Household`.

| | Read | Edit / delete |
|---|---|---|
| `Private` | creator | creator |
| `Household` | creator's household | creator, or an Owner / Adult of the creator's household |
| `Public` | everyone | creator, or an Owner / Adult of the creator's household |

A Guest never writes to the library. Only the creator changes an item's
visibility. Responses carry `canEdit` so the UI hides actions the caller can't
take.

### DietPlanner migration

- Personal tables: replace `user_id` with `person_id` (#222).
- Shared resources need no schema change — scoping is resolved per request (above).

> **Pre-release note (#221).** The app has no production users, so there is no
> historical data to back-fill. #221 ships nothing. A fresh account gets a `Person`
> on login (`SyncCurrentPerson`) but **not** a `Household` — the frontend onboarding
> (§7) catches `GET /api/households/me → 404` and drives the user through
> `POST /api/households` to name their home. Invitation resolution relies on
> people existing without a household until they act, so auto-provisioning one on login is
> deliberately avoided.

## 7. Frontend (`src/modules/household`)

Follows the module-registry pattern (`shared/lib/module-registry.ts`).

- **Pages**
  - `HouseholdPage` — member list with role, rename household, add member,
    pending invitations, remove member, leave household; an owner or adult renames a
    managed member from its menu, and an owner gives one their own account there.
  - `AddMemberDialog` — for an owner tabbed: invite by email · create managed
    member; for an adult only the managed member form. An invite always creates a
    pending invitation (#251) — never immediate membership.
  - `TakeoverRequests` — shown on `HouseholdPage` when the caller has no household yet; lists the
    managed profiles they were asked to take over, with accept (after a confirmation) / decline.
  - `MyInvitations` — shown on `HouseholdPage` when the caller has no household
    yet; lists invitations addressed to them with accept / decline actions. The
    "You've joined" toast fires from a successful accept, not globally.
- **Onboarding** — after person sync and invitation resolution, a person without
  a household must explicitly create one before entering feature pages. Prefill
  the editable name with “My home” / “Mój dom”; “Get started” / “Rozpocznij”
  creates the single-member household with the caller as owner. There is no skip.
  Adding other people is optional after creation. Keep the app shell visible
  during loading and errors, with retry; errors must not be treated as absence
  of a household. Existing members go directly to their requested page.
- **State**
  - `HouseholdProvider` mounted in the app shell; `useHousehold()` exported from
    the module `index.ts` returning `{ household, myRole, myPersonId, members,
    isLoading, isError, refetch }`.
  - Other modules (DietPlanner) consume `useHousehold()` for member pickers,
    "assigned to" selectors and "shared with the household" badges.
- **Nav** — a `Household` item in the settings area of the sidebar.
- **API types** generated from the OpenAPI spec
  (`npm run generate:api:household` — new script).

## 8. Delivery plan

### Phase 1 — foundation (epic #213)

| Issue | |
|---|---|
| #214 | scaffold module (delivered) |
| #215 | Person registry + login upsert + claims transformer |
| #216 | Household + HouseholdMember aggregate + role rules |
| #217 | commands, queries, API endpoints |
| #218 | HouseholdInvitation foundation; explicit accept/decline added in #251 (no email) |
| #219 | Contracts — IHouseholdQueryService + integration events |
| #220 | convert managed member to real account |
| #221 | provisioning decision: no backfill needed; person sync plus explicit household creation |
| #222 | re-key DietPlanner personal data on PersonId |
| #223 | scope DietPlanner shopping list to household |
| #224 | UI — household module |
| #225 | UI — HouseholdProvider + useHousehold + accept-invite toast |
| #226 | integration tests |
| #227 | e2e — owner adds member, member sees shared shopping list |

Prerequisite #234 (shared infra: support multiple Style-1 EF modules) is delivered.

### Phase 2 — shared planning (epic #228)

| Issue | |
|---|---|
| #229 | plan and read meals for household members |
| #419 | household calendar — person filter and assign picker |
| #230 | recipe and product visibility |
| #420 | visibility selector and badges in the library |
| #421 | align this design doc with phase 2 |

Dropped: email invitations (#231) and the Authentik Admin API user picker
(#232) — in-app invite + explicit accept (#251) is the final design.

### Phase 3 — budget module (epic #233)

Accepted plan: [Budget design and delivery plan](../budget/README.md)
(approved 2026-09-29; review amendments accepted 2026-10-02). Expense log with categorization, monthly envelope limits,
private/shared visibility, and settlement. Includes approved delivery slices and
the owner decision log.

- New `Budget` module, household-scoped, `BudgetAccount` envelopes with
  `Visibility`, `PaidByPersonId` vs `AddedByPersonId`, soft duplicate hints
  through the existing visible expense list before save.
- Bank / CSV import and merchant refunds are follow-ups outside this epic’s v1
  completion gate. The Budget plan explains proposed refund behavior.

## 9. When multi-household becomes worth it

Revisit the "one household per person" decision when a real case appears:

- shared custody — a child's meals planned across two homes;
- co-parenting adults managing a child's resources across an ex's household;
- managing an aging parent's separate household (their shopping, their
  medication calendar) alongside your own;
- a shared flat list **and** a separate family-back-home household;
- a temporary second household for a trip, archived afterwards.

The schema already allows it (join table). The cost is entirely in request
scoping (an active-household switcher, `household_id` becomes a list, every
shared endpoint picks one) and UI — not in data model. Budget rows are explicitly
keyed by `HouseholdId`; multi-household support would still require replacing its
single-context `GetHouseholdContextForUserAsync` access lookup with an active-household
contract and updating authorization accordingly.

## 10. Open items

None. Resolved: claims travel via `HouseholdClaimsTransformation`; the
backfill was not needed (#221, pre-release).
