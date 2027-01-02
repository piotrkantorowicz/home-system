namespace Budget.Domain.Abstractions;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;

/// <summary>
/// Write-side access to the <c>BudgetCategory</c> aggregate. Callers hold the household lock
/// (<see cref="IBudgetRepository.LockHouseholdAsync"/>), so two requests never store the same name or code.
/// </summary>
public interface IBudgetCategoryRepository
{
    /// <summary>Loads a stored category for modification, or <see langword="null"/> when the budget has no row for it.</summary>
    /// <param name="budgetId">The budget.</param>
    /// <param name="code">The category code.</param>
    /// <param name="ct">Cancellation token.</param>
    Task<BudgetCategory?> GetAsync(BudgetId budgetId, ExpenseCategoryCode code, CancellationToken ct);

    /// <summary>Stages a category row for the next commit.</summary>
    /// <param name="category">The category to add.</param>
    /// <param name="ct">Cancellation token.</param>
    Task AddAsync(BudgetCategory category, CancellationToken ct);
}
