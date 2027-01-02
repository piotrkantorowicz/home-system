namespace Budget.Domain.Abstractions;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;

/// <summary>Loads and stores recurring expenses with their participants and decisions.</summary>
public interface IRecurringExpenseRepository
{
    /// <summary>Adds a new record.</summary>
    /// <param name="recurring">The record.</param>
    /// <param name="ct">Cancels the call.</param>
    Task AddAsync(RecurringExpense recurring, CancellationToken ct);

    /// <summary>Serialises submissions with the same key until the transaction ends.</summary>
    /// <param name="budgetId">The budget.</param>
    /// <param name="actorPersonId">Who submits.</param>
    /// <param name="clientRequestId">The key.</param>
    /// <param name="ct">Cancels the call.</param>
    Task LockRequestAsync(BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct);

    /// <summary>Serialises changes of one record and its entries until the transaction ends.</summary>
    /// <param name="recurringExpenseId">The record.</param>
    /// <param name="ct">Cancels the call.</param>
    Task LockAsync(Guid recurringExpenseId, CancellationToken ct);

    /// <summary>The record that an earlier submission with this key added.</summary>
    /// <param name="budgetId">The budget.</param>
    /// <param name="actorPersonId">Who submitted.</param>
    /// <param name="clientRequestId">The key.</param>
    /// <param name="ct">Cancels the call.</param>
    Task<RecurringExpense?> FindByRequestAsync(BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct);

    /// <summary>One record of the budget.</summary>
    /// <param name="id">The record.</param>
    /// <param name="budgetId">The budget.</param>
    /// <param name="ct">Cancels the call.</param>
    Task<RecurringExpense?> GetAsync(RecurringExpenseId id, BudgetId budgetId, CancellationToken ct);
}
