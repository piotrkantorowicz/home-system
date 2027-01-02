namespace Budget.Application.Commands.UpdateRecurringExpense;

using Budget.Application.Common;
using Budget.Application.Queries.ListRecurringExpenses;
using Shared.Abstractions.Cqrs;

/// <summary>Changes what the undecided entries of a recurring expense propose.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="RecurringExpenseId">The recurring expense.</param>
/// <param name="ExpectedRevision">The revision the caller saw.</param>
/// <param name="Terms">All new values.</param>
/// <param name="EndsOn">The last possible date; <see langword="null"/> for no end.</param>
public sealed record UpdateRecurringExpenseCommand(
    string AuthSubject, Guid RecurringExpenseId, int ExpectedRevision, RecurringTermsInput Terms, DateOnly? EndsOn) : ICommand<RecurringExpenseDto>;
