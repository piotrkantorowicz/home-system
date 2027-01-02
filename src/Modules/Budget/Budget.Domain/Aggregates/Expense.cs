namespace Budget.Domain.Aggregates;

using global::Budget.Domain.Entities;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// One recorded purchase: money, category, date, payer/recorder with name snapshots, and the exact
/// stored shares of a shared expense. Created with revision 1 in the same transaction.
/// </summary>
public sealed class Expense : AggregateRoot<ExpenseId>
{
    /// <summary>Maximum length of an update/void reason.</summary>
    public const int MaxReasonLength = 200;

    /// <summary>Maximum length of the optional description.</summary>
    public const int MaxDescriptionLength = 80;

    /// <summary>The <see cref="ImportScope"/> shared by every household envelope.</summary>
    public const string HouseholdImportScope = "household";

    /// <summary>Why an archived envelope rejects a new expense, shared by the import paths that check it early.</summary>
    public const string ArchivedEnvelopeMessage = "This envelope is archived and cannot receive new expenses.";

    /// <summary>The import scope of an envelope: shared for household envelopes, the owner for personal ones.</summary>
    /// <param name="visibility">The envelope's visibility.</param>
    /// <param name="ownerPersonId">The envelope's owner; always set on a personal envelope.</param>
    public static string ImportScopeOf(AccountVisibility visibility, Guid? ownerPersonId)
        => visibility == AccountVisibility.Household
            ? HouseholdImportScope
            : ownerPersonId?.ToString() ?? throw new BudgetDomainException("A personal envelope needs an owner.");

    private readonly List<ExpenseShare> _shares = [];
    private readonly List<ExpenseCategoryLine> _categoryLines = [];
    private readonly List<ExpenseRevision> _revisions = [];
    private readonly List<Refund> _refunds = [];

    private Expense() { }

    /// <summary>Records an expense and its creation revision.</summary>
    /// <param name="id">Identifier for the new expense.</param>
    /// <param name="account">The envelope; must accept new entries (not archived).</param>
    /// <param name="amount">Positive amount.</param>
    /// <param name="split">Reporting category, or the lines of a split expense.</param>
    /// <param name="occurredOn">Purchase date.</param>
    /// <param name="funding">Funding source.</param>
    /// <param name="paidBy">Whose money paid; required for <see cref="FundingSource.Individual"/>, forbidden for household funds.</param>
    /// <param name="addedBy">The human recording it.</param>
    /// <param name="participants">Adults sharing the cost equally; empty for household funds and personal expenses.</param>
    /// <param name="clientRequestId">Idempotency key of the submission.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <param name="description">Optional short note, already normalised with <see cref="NormalizeDescription"/>.</param>
    /// <param name="importSourceKey">The statement row's source key when imported; its scope follows from the envelope and revision 1 is an <c>Import</c>.</param>
    /// <param name="merchant">Optional merchant as shown.</param>
    /// <param name="entry">The recurring expense and scheduled date that this expense confirms.</param>
    /// <exception cref="BudgetDomainException">The envelope is archived, the description or merchant is invalid, the lines do not add up, or the funding/payer/participants combination is invalid.</exception>
    public static Expense Create(
        ExpenseId id,
        BudgetAccount account,
        Money amount,
        CategorySplit split,
        DateOnly occurredOn,
        FundingSource funding,
        PersonRef? paidBy,
        PersonRef addedBy,
        IReadOnlyCollection<PersonRef> participants,
        Guid clientRequestId,
        DateTime now,
        string? description = null,
        string? importSourceKey = null,
        string? merchant = null,
        (RecurringExpenseId Id, DateOnly DueOn)? entry = null)
    {
        if (account.IsArchived)
            throw new BudgetDomainException(ArchivedEnvelopeMessage);

        ValidateFunding(funding, paidBy, participants);
        split.EnsureAddsUpTo(amount);
        description = NormalizeDescription(description);
        merchant = NormalizeMerchant(merchant);

        var expense = new Expense
        {
            Id = id,
            BudgetId = account.BudgetId,
            BudgetAccountId = account.Id,
            Amount = amount.Amount,
            Category = split.Main,
            OccurredOn = occurredOn,
            Description = description,
            Merchant = merchant,
            MerchantKey = merchant is null ? null : ValueObjects.Merchant.KeyOf(merchant),
            FundingSource = funding,
            PaidByPersonId = paidBy?.PersonId,
            PaidByDisplayName = paidBy?.DisplayName,
            AddedByPersonId = addedBy.PersonId,
            AddedByDisplayName = addedBy.DisplayName,
            CreatedAt = now,
            Revision = 1,
            ImportScope = importSourceKey is null ? null : ImportScopeOf(account.Visibility, account.OwnerPersonId),
            ImportSourceKey = importSourceKey,
        };

        if (participants.Count > 0)
            foreach (var (person, share) in EqualSplit.Compute(amount, participants))
                expense._shares.Add(new ExpenseShare(id, person, share));

        expense.ReplaceCategoryLines(split, expense.Revision);

        var request = new ExpenseRequest(
            importSourceKey is null ? "Create" : "Import", account.Id.Value, amount.ToString(), split.Main.LegacyCategory, occurredOn, funding,
            paidBy?.PersonId, [.. participants.Select(p => p.PersonId).Order()], Description: description, CategoryCode: split.Main.Value, Merchant: merchant,
            RecurringExpenseId: entry?.Id.Value, DueOn: entry?.DueOn)
        {
            Lines = split.ToSnapshots(),
        };
        expense._revisions.Add(new ExpenseRevision(id, account.BudgetId, 1, addedBy.PersonId, addedBy.DisplayName, clientRequestId, request, null, expense.ToSnapshot(), now));

        return expense;
    }

    /// <summary>
    /// An expense may move only between envelopes the same people can see, so no correction changes who
    /// sees it, what counts in settlement or its import scope. The target must accept new entries.
    /// </summary>
    /// <param name="from">The envelope it is in.</param>
    /// <param name="to">The envelope it should move to.</param>
    /// <exception cref="BudgetDomainException">The target is archived or seen by different people.</exception>
    public static void EnsureCanMove(BudgetAccount from, BudgetAccount to)
    {
        if (to.BudgetId != from.BudgetId || to.Visibility != from.Visibility || to.OwnerPersonId != from.OwnerPersonId)
            throw new BudgetDomainException(
                "An expense can only move between envelopes the same people can see. To change who sees it, void it and record it again.");

        if (to.IsArchived)
            throw new BudgetDomainException(ArchivedEnvelopeMessage);
    }

    /// <summary>
    /// Corrects the expense in place and appends a full revision. Recorder and creation
    /// time never change. Shares are kept exactly when amount and participants are unchanged,
    /// otherwise recomputed for the supplied participants.
    /// </summary>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="reason">Short reason, 1–200 characters after trimming.</param>
    /// <param name="amount">New amount.</param>
    /// <param name="split">New category or lines; one category that was not sent as a line is refused for a split expense.</param>
    /// <param name="occurredOn">New purchase date.</param>
    /// <param name="funding">New funding source.</param>
    /// <param name="paidBy">New payer under the same rules as creation.</param>
    /// <param name="participants">New participants; may include people who left, but the caller only passes retained ones.</param>
    /// <param name="actor">Who is correcting it.</param>
    /// <param name="clientRequestId">Idempotency key of the submission.</param>
    /// <param name="request">The normalised request, stored with the revision.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <param name="description">New description (replaces the old one; <see langword="null"/> clears it).</param>
    /// <param name="merchant">New merchant; <see langword="null"/> keeps the current one and a blank text clears it.</param>
    /// <param name="move">The current and new envelope when the correction moves it; see <see cref="EnsureCanMove"/>.</param>
    /// <exception cref="ConflictException">The expense changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">The expense is void, the reason, description or merchant is invalid, the lines do not add up or are missing, the funding combination is invalid, or the move is not allowed.</exception>
    public void Update(
        int expectedRevision,
        string reason,
        Money amount,
        CategorySplit split,
        DateOnly occurredOn,
        FundingSource funding,
        PersonRef? paidBy,
        IReadOnlyCollection<PersonRef> participants,
        PersonRef actor,
        Guid clientRequestId,
        ExpenseRequest request,
        DateTime now,
        string? description = null,
        string? merchant = null,
        (BudgetAccount From, BudgetAccount To)? move = null)
    {
        EnsureEditable(expectedRevision);
        if (move is var (from, to))
            EnsureCanMove(from, to);
        var trimmedReason = NormalizeReason(reason);
        ValidateFunding(funding, paidBy, participants);
        if (IsSplit && !split.HasLineAmounts)
            throw new BudgetDomainException("This expense is split across categories. Send its lines, or one line to undo the split.") { Code = BudgetErrorCodes.ExpenseIsSplit };
        split.EnsureAddsUpTo(amount);
        if (ActiveRefunds.Any()
            && (move is not null || amount.Amount != Amount || !IsSameSplit(split) || occurredOn != OccurredOn || funding != FundingSource
                || paidBy?.PersonId != PaidByPersonId || !HasSameParticipants(participants)))
        {
            throw new BudgetDomainException("This expense has refunds, so only its note and merchant can change. Void the refunds first.")
            {
                Code = BudgetErrorCodes.ExpenseHasRefunds,
            };
        }

        var normalizedDescription = NormalizeDescription(description);
        var newMerchant = merchant is null ? Merchant : NormalizeMerchant(merchant);

        var sameShares = amount.Amount == Amount && HasSameParticipants(participants);

        BudgetAccountId = move?.To.Id ?? BudgetAccountId;
        Amount = amount.Amount;
        Category = split.Main;
        ReplaceCategoryLines(split, Revision + 1);
        OccurredOn = occurredOn;
        Description = normalizedDescription;
        Merchant = newMerchant;
        MerchantKey = newMerchant is null ? null : ValueObjects.Merchant.KeyOf(newMerchant);
        FundingSource = funding;
        PaidByPersonId = paidBy?.PersonId;
        PaidByDisplayName = paidBy?.DisplayName;

        if (!sameShares)
            ReplaceShares(participants.Count == 0 ? [] : EqualSplit.Compute(amount, participants));

        AppendRevision(actor, clientRequestId, request, trimmedReason, now);
    }

    /// <summary>Marks the expense void and appends a revision. Financial fields stay as they were.</summary>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="reason">Short reason, 1–200 characters after trimming.</param>
    /// <param name="actor">Who is voiding it.</param>
    /// <param name="clientRequestId">Idempotency key of the submission.</param>
    /// <param name="request">The normalised request, stored with the revision.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="ConflictException">The expense changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">The expense is already void or the reason is invalid.</exception>
    public void Void(int expectedRevision, string reason, PersonRef actor, Guid clientRequestId, ExpenseRequest request, DateTime now)
    {
        EnsureEditable(expectedRevision);
        if (ActiveRefunds.Any())
            throw new BudgetDomainException("This expense has refunds. Void them first.") { Code = BudgetErrorCodes.ExpenseHasRefunds };
        var trimmedReason = NormalizeReason(reason);

        foreach (var line in CurrentCategoryLines().ToList())
            line.CarryTo(Revision + 1);
        IsVoided = true;
        VoidedAt = now;
        AppendRevision(actor, clientRequestId, request, trimmedReason, now);
    }

    /// <summary>
    /// Records money that the merchant gave back. It is divided among the people who shared the cost and, separately,
    /// among the categories, each in proportion to what is not refunded yet.
    /// </summary>
    /// <param name="id">Identifier for the new refund.</param>
    /// <param name="expectedRevision">The revision of the expense that the caller saw.</param>
    /// <param name="amount">Positive amount, at most what is left.</param>
    /// <param name="receivedOn">When it came back; not before the purchase.</param>
    /// <param name="note">Optional note.</param>
    /// <param name="lines">Amounts per category chosen by the user; <see langword="null"/> divides them in proportion.</param>
    /// <param name="actor">Who records it.</param>
    /// <param name="clientRequestId">Idempotency key of the submission.</param>
    /// <param name="request">The normalised submission, to recognise a retry.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="ConflictException">The expense changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">The expense is voided, or the refund does not fit what is left of it.</exception>
    public Refund RecordRefund(
        RefundId id, int expectedRevision, Money amount, DateOnly receivedOn, string? note, IReadOnlyCollection<CategoryLine>? lines,
        PersonRef actor, Guid clientRequestId, string request, DateTime now)
    {
        EnsureEditable(expectedRevision);
        if (receivedOn < OccurredOn)
            throw new BudgetDomainException("A refund cannot be received before the purchase.");
        if (amount.MinorUnits <= 0)
            throw new BudgetDomainException("The amount of a refund must be positive.");

        var active = ActiveRefunds.ToList();
        if (amount.Amount > Amount - active.Sum(r => r.Amount))
            throw TooHigh("The refund is higher than what is left of the expense.");

        var shares = _shares.OrderBy(s => s.PersonId).ToList();
        var returned = shares.Count == 0
            ? []
            : ProportionalSplit.Compute(amount.MinorUnits, [.. shares.Select(s => Minor(s.Amount - active.Sum(r => r.Shares.Where(x => x.PersonId == s.PersonId).Sum(x => x.Amount))))]);

        var refund = new Refund(
            id, this, amount, receivedOn, note, shares.Zip(returned), DivideCategories(amount, lines, active), actor, clientRequestId, request, now);
        _refunds.Add(refund);
        return refund;
    }

    /// <summary>Voids a refund, which gives back exactly what it had taken. Voiding it again changes nothing.</summary>
    /// <param name="id">A refund of this expense.</param>
    /// <param name="expectedRevision">The revision of the refund that the caller saw.</param>
    /// <param name="reason">Why, 1–<see cref="MaxReasonLength"/> characters.</param>
    /// <param name="actor">Who voids it.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <returns>The refund, or <see langword="null"/> when this expense has no such refund.</returns>
    /// <exception cref="ConflictException">The refund changed since <paramref name="expectedRevision"/>.</exception>
    public Refund? VoidRefund(RefundId id, int expectedRevision, string reason, PersonRef actor, DateTime now)
    {
        var refund = _refunds.Find(r => r.Id == id);
        if (refund is { IsVoided: false })
            refund.Void(expectedRevision, reason, actor, now);
        return refund;
    }

    private List<CategoryLine> DivideCategories(Money amount, IReadOnlyCollection<CategoryLine>? lines, List<Refund> active)
    {
        var left = (IsSplit ? CurrentCategoryLines().Select(l => (l.Category, l.Amount)) : [(Category, Amount)])
            .OrderBy(l => l.Category.Value, StringComparer.Ordinal)
            .Select(l => (l.Category, MinorUnits: Minor(l.Amount - active.Sum(r => r.CategoryLines.Where(x => x.Category == l.Category).Sum(x => x.Amount)))))
            .ToList();

        if (lines is null)
        {
            return [.. left.Zip(ProportionalSplit.Compute(amount.MinorUnits, [.. left.Select(l => l.MinorUnits)]))
                .Where(x => x.Second > 0)
                .Select(x => new CategoryLine(x.First.Category, Money.FromMinorUnits(x.Second)))];
        }

        CategorySplit.Of(lines).EnsureAddsUpTo(amount);
        foreach (var line in lines)
        {
            if (left.Find(l => l.Category == line.Category) is not { Category: not null } part)
                throw new BudgetDomainException("A refund can only use the categories of its expense.");
            if (line.Amount.MinorUnits > part.MinorUnits)
                throw TooHigh("The refund of a category is higher than what is left of it.");
        }

        return [.. lines];
    }

    private static long Minor(decimal amount) => Money.FromDecimal(amount).MinorUnits;

    private static BudgetDomainException TooHigh(string message) => new(message) { Code = BudgetErrorCodes.RefundTooHigh };

    private bool HasSameParticipants(IReadOnlyCollection<PersonRef> participants)
        => participants.Select(p => p.PersonId).Order().SequenceEqual(_shares.Select(s => s.PersonId).Order());

    private bool IsSameSplit(CategorySplit split)
        => IsSplit
            ? split.Lines.Select(l => (l.Category.Value, l.Amount.Amount)).ToHashSet().SetEquals(CurrentCategoryLines().Select(l => (l.Category.Value, l.Amount)))
            : split.Lines.Count == 0 && split.Main == Category;

    private void EnsureEditable(int expectedRevision)
    {
        if (IsVoided)
            throw new BudgetDomainException("A voided expense cannot be changed.");

        if (Revision != expectedRevision)
            throw new ConflictException("This expense was changed by someone else. Reload and try again.");
    }

    private void AppendRevision(PersonRef actor, Guid clientRequestId, ExpenseRequest request, string reason, DateTime now)
    {
        Revision++;
        _revisions.Add(new ExpenseRevision(Id, BudgetId, Revision, actor.PersonId, actor.DisplayName, clientRequestId, request, reason, ToSnapshot(), now));
    }

    private void ReplaceShares(IReadOnlyList<(PersonRef Person, Money Amount)> computed)
    {
        // Mutate in place so EF sees updates/inserts/deletes by key, never a delete + re-insert of one key.
        _shares.RemoveAll(s => computed.All(c => c.Person.PersonId != s.PersonId));
        foreach (var (person, share) in computed)
        {
            var existing = _shares.Find(s => s.PersonId == person.PersonId);
            if (existing is null) _shares.Add(new ExpenseShare(Id, person, share));
            else existing.Update(person, share);
        }
    }

    // In place for the same reason as the shares. Lines left over from another revision go too.
    private void ReplaceCategoryLines(CategorySplit split, int revision)
    {
        _categoryLines.RemoveAll(l => split.Lines.All(s => s.Category != l.Category));
        foreach (var line in split.Lines)
        {
            var existing = _categoryLines.Find(l => l.Category == line.Category);
            if (existing is null) _categoryLines.Add(new ExpenseCategoryLine(Id, line, revision));
            else existing.Update(line.Amount, revision);
        }
    }

    internal static string? NormalizeMerchant(string? merchant)
        => ValueObjects.Merchant.TryNormalize(merchant, out var name)
            ? name
            : throw new BudgetDomainException($"A merchant is at most {ValueObjects.Merchant.MaxLength} characters without control characters.");

    /// <summary>Collapses whitespace runs to single spaces and trims; blank becomes <see langword="null"/>.</summary>
    /// <param name="description">Raw input.</param>
    /// <exception cref="BudgetDomainException">Longer than <see cref="MaxDescriptionLength"/> after normalising.</exception>
    public static string? NormalizeDescription(string? description)
        => TryNormalizeDescription(description, out var normalized)
            ? normalized
            : throw new BudgetDomainException($"A description can be at most {MaxDescriptionLength} characters.");

    /// <summary>Like <see cref="NormalizeDescription"/> but reports an over-long description instead of throwing.</summary>
    /// <param name="description">Raw input.</param>
    /// <param name="normalized">The normalised text, or <see langword="null"/> when blank or too long.</param>
    public static bool TryNormalizeDescription(string? description, out string? normalized)
    {
        normalized = string.IsNullOrWhiteSpace(description)
            ? null
            : string.Join(' ', description.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (normalized is not { Length: > MaxDescriptionLength })
            return true;

        normalized = null;
        return false;
    }

    internal static string NormalizeReason(string? reason)
    {
        var trimmed = reason?.Trim();
        if (string.IsNullOrEmpty(trimmed) || trimmed.Length > MaxReasonLength)
            throw new BudgetDomainException($"A reason of 1–{MaxReasonLength} characters is required.");

        return trimmed;
    }

    internal static void ValidateFunding(FundingSource funding, PersonRef? paidBy, IReadOnlyCollection<PersonRef> participants)
    {
        if (funding == FundingSource.Individual && paidBy is null)
            throw new BudgetDomainException("An individually funded expense needs a payer.");

        if (funding == FundingSource.HouseholdFunds && (paidBy is not null || participants.Count > 0))
            throw new BudgetDomainException("Household funds have no payer and are not split.");

        if (participants.Select(p => p.PersonId).Distinct().Count() != participants.Count)
            throw new BudgetDomainException("A participant can only be listed once.");
    }

    /// <summary>The budget this expense belongs to.</summary>
    public BudgetId BudgetId { get; private set; } = default!;

    /// <summary>The envelope it counts in; a correction may move it (<see cref="EnsureCanMove"/>).</summary>
    public BudgetAccountId BudgetAccountId { get; private set; } = default!;

    /// <summary>Amount, two decimals.</summary>
    public decimal Amount { get; private set; }

    /// <summary>Reporting category; the main one of a split expense.</summary>
    public ExpenseCategoryCode Category { get; private set; } = default!;

    /// <summary>Purchase date.</summary>
    public DateOnly OccurredOn { get; private set; }

    /// <summary>Optional short note, at most <see cref="MaxDescriptionLength"/> characters; <see langword="null"/> when none.</summary>
    public string? Description { get; private set; }

    /// <summary>Optional merchant as shown, at most 80 characters; <see langword="null"/> when none or recorded before merchants existed.</summary>
    public string? Merchant { get; private set; }

    /// <summary>The merchant in the form that reports group by; see <see cref="ValueObjects.Merchant.KeyOf"/>.</summary>
    public string? MerchantKey { get; private set; }

    /// <summary>Where the money came from.</summary>
    public FundingSource FundingSource { get; private set; }

    /// <summary>Whose personal money paid; <see langword="null"/> for household funds.</summary>
    public Guid? PaidByPersonId { get; private set; }

    /// <summary>Payer name snapshot.</summary>
    public string? PaidByDisplayName { get; private set; }

    /// <summary>The human who entered it (immutable).</summary>
    public Guid AddedByPersonId { get; private set; }

    /// <summary>Recorder name snapshot.</summary>
    public string AddedByDisplayName { get; private set; } = default!;

    /// <summary>Creation time, UTC.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Current revision number; 1 after creation.</summary>
    public int Revision { get; private set; }

    /// <summary>Whether the expense was voided; void expenses no longer count and cannot be edited.</summary>
    public bool IsVoided { get; private set; }

    /// <summary>When it was voided, UTC.</summary>
    public DateTime? VoidedAt { get; private set; }

    /// <summary>
    /// Privacy scope of <see cref="ImportSourceKey"/>: <see cref="HouseholdImportScope"/> or the personal
    /// envelope owner's ID (<c>bank-import.md</c> §4.2); <see langword="null"/> for a manual entry.
    /// </summary>
    public string? ImportScope { get; private set; }

    /// <summary>
    /// Hashed bank reference or fingerprint of the statement row this expense came from, unique per
    /// budget and <see cref="ImportScope"/> among expenses that are not void, so a voided row can be imported again.
    /// </summary>
    public string? ImportSourceKey { get; private set; }

    /// <summary>
    /// Concurrency token mapped to PostgreSQL's <c>xmin</c>; never set by domain logic. Every
    /// update — including share-only ones — rewrites this row, so the check always applies.
    /// </summary>
    public uint Version { get; }

    /// <summary>The stored equal shares; empty unless individually funded and shared.</summary>
    public IReadOnlyCollection<ExpenseShare> Shares => _shares;

    /// <summary>The stored category lines, including ones left over from another revision; see <see cref="CurrentCategoryLines"/>.</summary>
    public IReadOnlyCollection<ExpenseCategoryLine> CategoryLines => _categoryLines;

    /// <summary>The lines of this revision; empty when the expense has one category.</summary>
    public IEnumerable<ExpenseCategoryLine> CurrentCategoryLines() => _categoryLines.Where(l => l.Revision == Revision);

    private bool IsSplit => CurrentCategoryLines().Any();

    /// <summary>Immutable revision history, starting with creation.</summary>
    public IReadOnlyCollection<ExpenseRevision> Revisions => _revisions;

    /// <summary>Money given back, voided refunds included.</summary>
    public IReadOnlyCollection<Refund> Refunds => _refunds;

    private IEnumerable<Refund> ActiveRefunds => _refunds.Where(r => !r.IsVoided);

    private ExpenseSnapshot ToSnapshot() => new()
    {
        Amount = Amount,
        Category = Category.LegacyCategory,
        CategoryCode = Category.Value,
        OccurredOn = OccurredOn,
        Description = Description,
        Merchant = Merchant,
        Lines = IsSplit
            ? [.. CurrentCategoryLines().OrderBy(l => l.Category.Value, StringComparer.Ordinal)
                .Select(l => new CategoryLineSnapshot { CategoryCode = l.Category.Value, Amount = l.Amount })]
            : null,
        FundingSource = FundingSource,
        PaidByPersonId = PaidByPersonId,
        PaidByDisplayName = PaidByDisplayName,
        AddedByPersonId = AddedByPersonId,
        AddedByDisplayName = AddedByDisplayName,
        IsVoided = IsVoided,
        Shares = [.. _shares.Select(s => new ShareSnapshot
        {
            PersonId = s.PersonId,
            PersonDisplayName = s.PersonDisplayName,
            Amount = s.Amount,
        })],
    };
}
