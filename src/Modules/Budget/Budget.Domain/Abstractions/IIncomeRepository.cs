namespace Budget.Domain.Abstractions;

using Budget.Domain.Aggregates;
using Budget.Domain.Entities;
using Budget.Domain.ValueObjects;

/// <summary>Write-side access to the <c>Income</c> aggregate. Queries bypass it.</summary>
public interface IIncomeRepository
{
    /// <summary>Stages new income (with its creation revision) for the next commit.</summary>
    /// <param name="income">The income to add.</param>
    /// <param name="ct">Cancellation token.</param>
    Task AddAsync(Income income, CancellationToken ct);

    /// <summary>
    /// Serialises submissions that share a request identity for the rest of the transaction, so a concurrent
    /// retry waits for the winner's commit and then finds it.
    /// </summary>
    /// <param name="budgetId">The budget.</param>
    /// <param name="actorPersonId">The submitting person.</param>
    /// <param name="clientRequestId">The idempotency key.</param>
    /// <param name="ct">Cancellation token.</param>
    Task LockRequestAsync(BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct);

    /// <summary>Serialises writers of one income for the rest of the transaction. Call it before loading the income.</summary>
    /// <param name="incomeId">The income about to be changed.</param>
    /// <param name="ct">Cancellation token.</param>
    Task LockIncomeAsync(Guid incomeId, CancellationToken ct);

    /// <summary>Finds the revision a request identity already produced, if any.</summary>
    /// <param name="budgetId">The budget.</param>
    /// <param name="actorPersonId">The submitting person; other actors' keys are never matched.</param>
    /// <param name="clientRequestId">The idempotency key.</param>
    /// <param name="ct">Cancellation token.</param>
    Task<IncomeRevision?> FindRevisionByRequestAsync(BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct);

    /// <summary>Loads income for modification, or <see langword="null"/> when it is not in the budget.</summary>
    /// <param name="id">The income.</param>
    /// <param name="budgetId">The budget it must belong to.</param>
    /// <param name="ct">Cancellation token.</param>
    Task<Income?> GetAsync(IncomeId id, BudgetId budgetId, CancellationToken ct);
}
