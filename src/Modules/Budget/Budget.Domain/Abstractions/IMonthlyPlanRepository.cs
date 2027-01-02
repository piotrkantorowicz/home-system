namespace Budget.Domain.Abstractions;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;

/// <summary>Write-side access to the <c>MonthlyPlan</c> aggregate. Queries bypass it.</summary>
public interface IMonthlyPlanRepository
{
    /// <summary>
    /// Serialises writers of one plan for the rest of the transaction, so two first saves never race to a
    /// unique-key violation. Call it before loading the plan.
    /// </summary>
    /// <param name="budgetId">The budget.</param>
    /// <param name="ownerPersonId">Whose own plan; <see langword="null"/> for the shared plan.</param>
    /// <param name="month">The month.</param>
    /// <param name="ct">Cancellation token.</param>
    Task LockAsync(BudgetId budgetId, Guid? ownerPersonId, BudgetMonth month, CancellationToken ct);

    /// <summary>Loads the plan for modification, or <see langword="null"/> when the month has none.</summary>
    /// <param name="budgetId">The budget.</param>
    /// <param name="ownerPersonId">Whose own plan; <see langword="null"/> for the shared plan.</param>
    /// <param name="month">The month.</param>
    /// <param name="ct">Cancellation token.</param>
    Task<MonthlyPlan?> GetAsync(BudgetId budgetId, Guid? ownerPersonId, BudgetMonth month, CancellationToken ct);

    /// <summary>Stages a new plan for the next commit.</summary>
    /// <param name="plan">The plan to add.</param>
    /// <param name="ct">Cancellation token.</param>
    Task AddAsync(MonthlyPlan plan, CancellationToken ct);
}
