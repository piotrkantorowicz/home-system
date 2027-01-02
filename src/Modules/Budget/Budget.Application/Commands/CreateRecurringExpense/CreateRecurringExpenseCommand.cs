namespace Budget.Application.Commands.CreateRecurringExpense;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>Adds a recurring expense.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="ClientRequestId">Idempotency key of the submission.</param>
/// <param name="Terms">What each entry proposes.</param>
/// <param name="Interval"><c>Month</c>, <c>Quarter</c> or <c>Year</c>.</param>
/// <param name="StartsOn">The first date, at most one year in the past.</param>
/// <param name="EndsOn">The last possible date; <see langword="null"/> for no end.</param>
public sealed record CreateRecurringExpenseCommand(
    string AuthSubject, Guid ClientRequestId, RecurringTermsInput Terms, string Interval, DateOnly StartsOn, DateOnly? EndsOn)
    : ICommand<CreateRecurringExpenseResult>;
