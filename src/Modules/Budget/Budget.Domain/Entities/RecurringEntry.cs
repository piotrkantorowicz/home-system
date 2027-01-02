namespace Budget.Domain.Entities;

using Budget.Domain.ValueObjects;

/// <summary>
/// The decision about one date. Its key, the recurring expense and the date, is what makes one date give at most one expense.
/// </summary>
public sealed class RecurringEntry
{
    private RecurringEntry() { }

    internal RecurringEntry(RecurringExpenseId recurringExpenseId, DateOnly dueOn, ExpenseId? expenseId, PersonRef decidedBy, DateTime now)
    {
        RecurringExpenseId = recurringExpenseId;
        DueOn = dueOn;
        Status = expenseId is null ? RecurringEntryStatus.Skipped : RecurringEntryStatus.Confirmed;
        ExpenseId = expenseId;
        DecidedByPersonId = decidedBy.PersonId;
        DecidedAt = now;
    }

    /// <summary>The owning recurring expense.</summary>
    public RecurringExpenseId RecurringExpenseId { get; private set; } = default!;

    /// <summary>The scheduled date, also when the expense got another one.</summary>
    public DateOnly DueOn { get; private set; }

    /// <summary>The decision.</summary>
    public RecurringEntryStatus Status { get; private set; }

    /// <summary>The recorded expense; <see langword="null"/> when skipped. It stays when that expense is voided.</summary>
    public ExpenseId? ExpenseId { get; private set; }

    /// <summary>Who decided.</summary>
    public Guid DecidedByPersonId { get; private set; }

    /// <summary>When, UTC.</summary>
    public DateTime DecidedAt { get; private set; }
}
