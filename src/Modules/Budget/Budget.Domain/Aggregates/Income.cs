namespace Budget.Domain.Aggregates;

using global::Budget.Domain.Entities;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// Money that came in, private to one person or shared by the household's adults. It belongs to no envelope and
/// never counts in settling up. Who can see it is fixed: void it and record it again to change that.
/// </summary>
public sealed class Income : AggregateRoot<IncomeId>
{
    /// <summary>Maximum length of the source.</summary>
    public const int MaxSourceLength = 80;

    /// <summary>Maximum length of the optional note.</summary>
    public const int MaxNoteLength = 80;

    /// <summary>Maximum length of a correction or void reason.</summary>
    public const int MaxReasonLength = 200;

    private readonly List<IncomeRevision> _revisions = [];

    private Income() { }

    /// <summary>Records income and its creation revision.</summary>
    /// <param name="id">Identifier for the new income.</param>
    /// <param name="budgetId">The budget it belongs to.</param>
    /// <param name="amount">Positive amount.</param>
    /// <param name="receivedOn">Date the money came in.</param>
    /// <param name="source">Where it came from, 1–80 characters.</param>
    /// <param name="note">Optional note, at most 80 characters.</param>
    /// <param name="visibility">Who can see it.</param>
    /// <param name="ownerPersonId">Whose private income it is; <see langword="null"/> for shared income.</param>
    /// <param name="addedBy">The person recording it.</param>
    /// <param name="clientRequestId">Idempotency key of the submission.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="BudgetDomainException">The source or note is invalid, or the owner does not match the visibility.</exception>
    public static Income Create(
        IncomeId id,
        BudgetId budgetId,
        Money amount,
        DateOnly receivedOn,
        string source,
        string? note,
        AccountVisibility visibility,
        Guid? ownerPersonId,
        PersonRef addedBy,
        Guid clientRequestId,
        DateTime now)
    {
        if ((visibility == AccountVisibility.Personal) != ownerPersonId.HasValue)
            throw new BudgetDomainException("Private income needs an owner; shared income has none.");

        var income = new Income
        {
            Id = id,
            BudgetId = budgetId,
            Amount = amount.Amount,
            ReceivedOn = receivedOn,
            Source = NormalizeSource(source),
            Note = NormalizeNote(note),
            Visibility = visibility,
            OwnerPersonId = ownerPersonId,
            AddedByPersonId = addedBy.PersonId,
            AddedByDisplayName = addedBy.DisplayName,
            CreatedAt = now,
        };
        income.AppendRevision(addedBy, clientRequestId, RequestToCreate(amount, receivedOn, source, note, visibility, ownerPersonId), now);
        return income;
    }

    /// <summary>Corrects the income in place and appends a full revision. Visibility, owner and recorder never change.</summary>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="reason">Short reason, 1–200 characters after trimming.</param>
    /// <param name="amount">New amount.</param>
    /// <param name="receivedOn">New date.</param>
    /// <param name="source">New source.</param>
    /// <param name="note">New note; <see langword="null"/> clears it.</param>
    /// <param name="actor">Who is correcting it.</param>
    /// <param name="clientRequestId">Idempotency key of the submission.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="ConflictException">The income changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">The income is void, or the reason, source or note is invalid.</exception>
    public void Update(
        int expectedRevision, string reason, Money amount, DateOnly receivedOn, string source, string? note,
        PersonRef actor, Guid clientRequestId, DateTime now)
    {
        EnsureEditable(expectedRevision);
        var request = RequestToUpdate(Id, expectedRevision, reason, amount, receivedOn, source, note);

        Amount = amount.Amount;
        ReceivedOn = receivedOn;
        Source = request.Source!;
        Note = request.Note;
        AppendRevision(actor, clientRequestId, request, now);
    }

    /// <summary>Marks the income void and appends a revision. It stops counting; its values stay as they were.</summary>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="reason">Short reason, 1–200 characters after trimming.</param>
    /// <param name="actor">Who is voiding it.</param>
    /// <param name="clientRequestId">Idempotency key of the submission.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="ConflictException">The income changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">The income is already void or the reason is invalid.</exception>
    public void Void(int expectedRevision, string reason, PersonRef actor, Guid clientRequestId, DateTime now)
    {
        EnsureEditable(expectedRevision);
        var request = RequestToVoid(Id, expectedRevision, reason);

        IsVoided = true;
        VoidedAt = now;
        AppendRevision(actor, clientRequestId, request, now);
    }

    /// <summary>The identity of a create, as stored on revision 1 and compared with a retry.</summary>
    /// <param name="amount">The amount.</param>
    /// <param name="receivedOn">The date.</param>
    /// <param name="source">The source as sent.</param>
    /// <param name="note">The note as sent.</param>
    /// <param name="visibility">Who can see it.</param>
    /// <param name="ownerPersonId">The resolved owner.</param>
    public static IncomeRequest RequestToCreate(
        Money amount, DateOnly receivedOn, string source, string? note, AccountVisibility visibility, Guid? ownerPersonId)
        => new("Create", amount.ToString(), receivedOn, NormalizeSource(source), NormalizeNote(note), visibility.ToString(), ownerPersonId);

    /// <summary>The identity of a correction.</summary>
    /// <param name="id">The income.</param>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="reason">The reason as sent.</param>
    /// <param name="amount">The amount.</param>
    /// <param name="receivedOn">The date.</param>
    /// <param name="source">The source as sent.</param>
    /// <param name="note">The note as sent.</param>
    public static IncomeRequest RequestToUpdate(
        IncomeId id, int expectedRevision, string reason, Money amount, DateOnly receivedOn, string source, string? note)
        => new("Update", amount.ToString(), receivedOn, NormalizeSource(source), NormalizeNote(note),
            IncomeId: id.Value, ExpectedRevision: expectedRevision, Reason: NormalizeReason(reason));

    /// <summary>The identity of a void.</summary>
    /// <param name="id">The income.</param>
    /// <param name="expectedRevision">The revision the caller saw.</param>
    /// <param name="reason">The reason as sent.</param>
    public static IncomeRequest RequestToVoid(IncomeId id, int expectedRevision, string reason)
        => new("Void", IncomeId: id.Value, ExpectedRevision: expectedRevision, Reason: NormalizeReason(reason));

    /// <summary>Collapses whitespace runs to single spaces and trims; blank becomes <see langword="null"/>.</summary>
    /// <param name="text">Raw input.</param>
    public static string? Collapse(string? text)
        => string.IsNullOrWhiteSpace(text) ? null : string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    private static string NormalizeSource(string? source)
        => Collapse(source) is { Length: <= MaxSourceLength } text
            ? text
            : throw new BudgetDomainException($"A source of 1–{MaxSourceLength} characters is required.");

    private static string? NormalizeNote(string? note)
    {
        var text = Collapse(note);
        return text is { Length: > MaxNoteLength }
            ? throw new BudgetDomainException($"A note can be at most {MaxNoteLength} characters.")
            : text;
    }

    private static string NormalizeReason(string? reason)
        => reason?.Trim() is { Length: > 0 and <= MaxReasonLength } text
            ? text
            : throw new BudgetDomainException($"A reason of 1–{MaxReasonLength} characters is required.");

    private void EnsureEditable(int expectedRevision)
    {
        if (IsVoided)
            throw new BudgetDomainException("Voided income cannot be changed.");

        if (Revision != expectedRevision)
            throw new ConflictException("This income was changed by someone else. Reload and try again.");
    }

    private void AppendRevision(PersonRef actor, Guid clientRequestId, IncomeRequest request, DateTime now)
    {
        Revision++;
        _revisions.Add(new IncomeRevision(
            Id, BudgetId, Revision, actor, clientRequestId, request, new IncomeSnapshot(Amount, ReceivedOn, Source, Note, IsVoided), now));
    }

    /// <summary>The budget it belongs to.</summary>
    public BudgetId BudgetId { get; private set; } = default!;

    /// <summary>Amount, two decimals.</summary>
    public decimal Amount { get; private set; }

    /// <summary>Date the money came in; it counts in that month.</summary>
    public DateOnly ReceivedOn { get; private set; }

    /// <summary>Where it came from, e.g. an employer.</summary>
    public string Source { get; private set; } = default!;

    /// <summary>Optional note.</summary>
    public string? Note { get; private set; }

    /// <summary>Who can see it, under the same rules as an envelope (immutable).</summary>
    public AccountVisibility Visibility { get; private set; }

    /// <summary>Whose private income it is; <see langword="null"/> for shared income (immutable).</summary>
    public Guid? OwnerPersonId { get; private set; }

    /// <summary>The person who entered it (immutable).</summary>
    public Guid AddedByPersonId { get; private set; }

    /// <summary>Recorder name snapshot.</summary>
    public string AddedByDisplayName { get; private set; } = default!;

    /// <summary>Creation time, UTC.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Current revision number; 1 after creation.</summary>
    public int Revision { get; private set; }

    /// <summary>Whether it was voided; void income no longer counts and cannot be changed.</summary>
    public bool IsVoided { get; private set; }

    /// <summary>When it was voided, UTC.</summary>
    public DateTime? VoidedAt { get; private set; }

    /// <summary>Concurrency token mapped to PostgreSQL's <c>xmin</c>; never set by domain logic.</summary>
    public uint Version { get; }

    /// <summary>Immutable revision history, starting with creation.</summary>
    public IReadOnlyCollection<IncomeRevision> Revisions => _revisions;
}
