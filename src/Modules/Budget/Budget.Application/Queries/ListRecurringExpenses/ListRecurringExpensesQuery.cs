namespace Budget.Application.Queries.ListRecurringExpenses;

using Shared.Abstractions.Cqrs;

/// <summary>All recurring expenses of one scope, paused and ended ones included.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="Scope"><c>shared</c> or <c>personal</c>.</param>
/// <param name="OwnerPersonId">Personal scope only: whose envelopes; the caller when left out.</param>
public sealed record ListRecurringExpensesQuery(string AuthSubject, string? Scope, Guid? OwnerPersonId) : IQuery<IReadOnlyList<RecurringExpenseDto>>;
