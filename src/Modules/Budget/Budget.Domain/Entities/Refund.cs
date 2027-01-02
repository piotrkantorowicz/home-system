namespace Budget.Domain.Entities;

using Budget.Domain.Aggregates;
using Budget.Domain.Exceptions;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// Money that a merchant gave back for an expense. It keeps how it was divided among people and categories, so that
/// voiding it gives back exactly that. Recorded and voided only through <see cref="Expense"/>, which guards the limit.
/// </summary>
public sealed class Refund
{
    /// <summary>Longest note.</summary>
    public const int MaxNoteLength = 80;

    private readonly List<RefundShare> _shares = [];
    private readonly List<RefundCategoryLine> _categoryLines = [];

    private Refund() { }

    internal Refund(
        RefundId id, Expense expense, Money amount, DateOnly receivedOn, string? note, IEnumerable<(ExpenseShare Share, long MinorUnits)> shares,
        IEnumerable<CategoryLine> lines, PersonRef addedBy, Guid clientRequestId, string request, DateTime now)
    {
        Id = id;
        ExpenseId = expense.Id;
        BudgetId = expense.BudgetId;
        Amount = amount.Amount;
        ReceivedOn = receivedOn;
        Note = NormalizeNote(note);
        AddedByPersonId = addedBy.PersonId;
        AddedByDisplayName = addedBy.DisplayName;
        ClientRequestId = clientRequestId;
        Request = request;
        CreatedAt = now;
        Revision = 1;
        _shares.AddRange(shares.Select(s => new RefundShare(id, s.Share, s.MinorUnits)));
        _categoryLines.AddRange(lines.Select(l => new RefundCategoryLine(id, l)));
    }

    /// <summary>Collapses the spaces of a note.</summary>
    /// <param name="note">Raw input.</param>
    /// <returns><see langword="null"/> when nothing is left.</returns>
    /// <exception cref="BudgetDomainException">Longer than <see cref="MaxNoteLength"/>.</exception>
    public static string? NormalizeNote(string? note)
    {
        var text = Income.Collapse(note);
        return text is { Length: > MaxNoteLength }
            ? throw new BudgetDomainException($"A note can be at most {MaxNoteLength} characters.")
            : text;
    }

    internal void Void(int expectedRevision, string reason, PersonRef actor, DateTime now)
    {
        if (Revision != expectedRevision)
            throw new ConflictException("This refund was changed by someone else. Reload and try again.");

        VoidReason = Expense.NormalizeReason(reason);
        IsVoided = true;
        VoidedAt = now;
        VoidedByPersonId = actor.PersonId;
        VoidedByDisplayName = actor.DisplayName;
        Revision++;
    }

    /// <summary>Identifier.</summary>
    public RefundId Id { get; private set; } = default!;

    /// <summary>The refunded expense; its envelope decides who sees the refund.</summary>
    public ExpenseId ExpenseId { get; private set; } = default!;

    /// <summary>The budget, part of the request identity.</summary>
    public BudgetId BudgetId { get; private set; } = default!;

    /// <summary>Positive amount, two decimals.</summary>
    public decimal Amount { get; private set; }

    /// <summary>When the money came back; the refund counts in that month.</summary>
    public DateOnly ReceivedOn { get; private set; }

    /// <summary>Optional note.</summary>
    public string? Note { get; private set; }

    /// <summary>Who recorded it.</summary>
    public Guid AddedByPersonId { get; private set; }

    /// <summary>Name snapshot of who recorded it.</summary>
    public string AddedByDisplayName { get; private set; } = default!;

    /// <summary>Idempotency key of the submission.</summary>
    public Guid ClientRequestId { get; private set; }

    /// <summary>The normalised submission, to recognise a retry.</summary>
    public string Request { get; private set; } = default!;

    /// <summary>When it was recorded, UTC.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>1 when recorded, 2 when voided.</summary>
    public int Revision { get; private set; }

    /// <summary>A voided refund counts nowhere.</summary>
    public bool IsVoided { get; private set; }

    /// <summary>When it was voided, UTC.</summary>
    public DateTime? VoidedAt { get; private set; }

    /// <summary>Why it was voided.</summary>
    public string? VoidReason { get; private set; }

    /// <summary>Who voided it.</summary>
    public Guid? VoidedByPersonId { get; private set; }

    /// <summary>Name snapshot of who voided it.</summary>
    public string? VoidedByDisplayName { get; private set; }

    /// <summary>The returned share of each participant; empty when the expense has no shares.</summary>
    public IReadOnlyCollection<RefundShare> Shares => _shares;

    /// <summary>The amount per category; adds up to <see cref="Amount"/>.</summary>
    public IReadOnlyCollection<RefundCategoryLine> CategoryLines => _categoryLines;
}
