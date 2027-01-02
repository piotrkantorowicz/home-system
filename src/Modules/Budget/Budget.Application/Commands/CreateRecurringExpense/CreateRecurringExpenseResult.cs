namespace Budget.Application.Commands.CreateRecurringExpense;

using Budget.Application.Queries.ListRecurringExpenses;

/// <summary>The recurring expense, and whether this submission added it.</summary>
/// <param name="Recurring">The record as it is now.</param>
/// <param name="Created"><see langword="false"/> when an earlier submission with the same key added it.</param>
public sealed record CreateRecurringExpenseResult(RecurringExpenseDto Recurring, bool Created);
