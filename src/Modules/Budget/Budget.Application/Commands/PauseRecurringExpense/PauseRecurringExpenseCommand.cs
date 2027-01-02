namespace Budget.Application.Commands.PauseRecurringExpense;

using Budget.Application.Queries.ListRecurringExpenses;
using Shared.Abstractions.Cqrs;

/// <summary>Stops new entries of a recurring expense; those that were due already stay.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="RecurringExpenseId">The recurring expense.</param>
/// <param name="ExpectedRevision">The revision the caller saw.</param>
/// <param name="Today">The user's own date.</param>
public sealed record PauseRecurringExpenseCommand(string AuthSubject, Guid RecurringExpenseId, int ExpectedRevision, DateOnly Today) : ICommand<RecurringExpenseDto>;
