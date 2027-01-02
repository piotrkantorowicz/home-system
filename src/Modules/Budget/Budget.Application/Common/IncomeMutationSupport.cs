namespace Budget.Application.Common;

using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>Steps shared by the income commands: authorise the target, then recognise a retry.</summary>
internal static class IncomeMutationSupport
{
    /// <summary>Loads income in the caller's budget. Missing, other-household and invisible income is all not-found.</summary>
    public static async Task<Income> LoadAuthorizedAsync(
        this IIncomeRepository incomes, IBudgetRepository budgets, BudgetCaller caller, Guid incomeId, CancellationToken ct)
    {
        await incomes.LockIncomeAsync(incomeId, ct);
        var budget = await budgets.GetByHouseholdAsync(caller.HouseholdId, ct)
            ?? throw new NotFoundException("Income", incomeId);
        var income = await incomes.GetAsync(IncomeId.From(incomeId), budget.Id, ct);

        return income is not null && caller.CanAccess(income.Visibility, income.OwnerPersonId)
            ? income
            : throw new NotFoundException("Income", incomeId);
    }

    /// <summary>
    /// Serialises this request identity, then returns the original result when it was already committed; a reused
    /// key with a different request is a conflict. <see langword="null"/> means the request is new.
    /// </summary>
    public static async Task<IncomeMutationResult?> FindReplayAsync(
        this IIncomeRepository incomes, BudgetCaller caller, BudgetId budgetId, Guid clientRequestId, IncomeRequest request, CancellationToken ct)
    {
        await incomes.LockRequestAsync(budgetId, caller.PersonId, clientRequestId, ct);
        var previous = await incomes.FindRevisionByRequestAsync(budgetId, caller.PersonId, clientRequestId, ct);
        if (previous is null)
            return null;

        return previous.Request == request
            ? new IncomeMutationResult(previous.IncomeId.Value, previous.RevisionNumber, Created: false)
            : throw new ConflictException("This request ID was already used for a different request.");
    }
}
