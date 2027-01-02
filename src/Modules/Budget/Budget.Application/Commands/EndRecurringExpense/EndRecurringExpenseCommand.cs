namespace Budget.Application.Commands.EndRecurringExpense;

using Budget.Application.Queries.ListRecurringExpenses;
using Shared.Abstractions.Cqrs;

/// <summary>Ends a recurring expense; undecided entries up to the last date stay.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="RecurringExpenseId">The recurring expense.</param>
/// <param name="ExpectedRevision">The revision the caller saw.</param>
/// <param name="EndsOn">The last possible date.</param>
public sealed record EndRecurringExpenseCommand(string AuthSubject, Guid RecurringExpenseId, int ExpectedRevision, DateOnly EndsOn) : ICommand<RecurringExpenseDto>;
