namespace Budget.Application.Common;

using Budget.Application.Queries.ListRecurringExpenses;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>Loads a recurring expense for a change, with the caller's access checked and the record locked.</summary>
/// <param name="access">Resolves the caller.</param>
/// <param name="budgets">Finds the caller's budget.</param>
/// <param name="accounts">Loads the envelope.</param>
/// <param name="recurring">Loads the record.</param>
/// <param name="unitOfWork">Commits the change.</param>
internal sealed class RecurringMutationSupport(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IBudgetAccountRepository accounts,
    IRecurringExpenseRepository recurring,
    IBudgetUnitOfWork unitOfWork)
{
    /// <summary>Loads the record; a hidden one is as unknown as one that does not exist.</summary>
    /// <param name="authSubject">Caller's auth subject.</param>
    /// <param name="id">The record.</param>
    /// <param name="ct">Cancels the call.</param>
    /// <exception cref="NotFoundException">Unknown, or not visible to the caller.</exception>
    public async Task<(BudgetCaller Caller, RecurringExpense Recurring, BudgetAccount Account)> LoadAsync(string authSubject, Guid id, CancellationToken ct)
    {
        var caller = await access.RequireAccessAsync(authSubject, ct);
        await recurring.LockAsync(id, ct);
        if (await budgets.GetByHouseholdAsync(caller.HouseholdId, ct) is { } budget
            && await recurring.GetAsync(RecurringExpenseId.From(id), budget.Id, ct) is { } found
            && await accounts.GetAsync(found.BudgetAccountId, budget.Id, ct) is { } account
            && caller.CanAccess(account))
        {
            return (caller, found, account);
        }

        throw new NotFoundException("Recurring expense", id);
    }

    /// <summary>Loads the record, applies <paramref name="change"/> and stores it.</summary>
    /// <param name="authSubject">Caller's auth subject.</param>
    /// <param name="id">The record.</param>
    /// <param name="change">The change; gets who makes it.</param>
    /// <param name="ct">Cancels the call.</param>
    public async Task<RecurringExpenseDto> ChangeAsync(string authSubject, Guid id, Action<RecurringExpense, PersonRef> change, CancellationToken ct)
    {
        var (caller, found, _) = await LoadAsync(authSubject, id, ct);
        change(found, caller.Self);
        await unitOfWork.CommitOrThrowConflictAsync(ct);
        return found.ToDto(caller);
    }
}
