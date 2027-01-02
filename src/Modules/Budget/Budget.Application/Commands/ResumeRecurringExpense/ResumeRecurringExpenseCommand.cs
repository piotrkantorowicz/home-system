namespace Budget.Application.Commands.ResumeRecurringExpense;

using Budget.Application.Queries.ListRecurringExpenses;
using Shared.Abstractions.Cqrs;

/// <summary>Lets a paused recurring expense fall due again; dates of the pause are stored as skipped.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="RecurringExpenseId">The recurring expense.</param>
/// <param name="ExpectedRevision">The revision the caller saw.</param>
/// <param name="Today">The user's own date.</param>
public sealed record ResumeRecurringExpenseCommand(string AuthSubject, Guid RecurringExpenseId, int ExpectedRevision, DateOnly Today) : ICommand<RecurringExpenseDto>;
