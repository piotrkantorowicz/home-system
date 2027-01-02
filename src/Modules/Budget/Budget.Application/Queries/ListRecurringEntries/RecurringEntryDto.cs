namespace Budget.Application.Queries.ListRecurringEntries;

/// <summary>One date of a recurring expense. What it proposes is in the recurring expense.</summary>
/// <param name="RecurringExpenseId">The recurring expense.</param>
/// <param name="DueOn">The scheduled date.</param>
/// <param name="Status"><c>Undecided</c>, <c>Confirmed</c> or <c>Skipped</c>. Only a confirmed entry is spending.</param>
/// <param name="ExpenseId">The recorded expense of a confirmed entry, also when it was voided.</param>
public sealed record RecurringEntryDto(Guid RecurringExpenseId, DateOnly DueOn, string Status, Guid? ExpenseId);
