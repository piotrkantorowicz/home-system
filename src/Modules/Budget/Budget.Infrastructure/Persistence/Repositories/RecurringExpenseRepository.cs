namespace Budget.Infrastructure.Persistence.Repositories;

using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>EF Core implementation of <see cref="IRecurringExpenseRepository"/>.</summary>
/// <param name="dbContext">The module's context.</param>
internal sealed class RecurringExpenseRepository(BudgetDbContext dbContext) : IRecurringExpenseRepository
{
    /// <inheritdoc />
    public async Task AddAsync(RecurringExpense recurring, CancellationToken ct)
        => await dbContext.RecurringExpenses.AddAsync(recurring, ct);

    /// <inheritdoc />
    public Task LockRequestAsync(BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct)
        => LockKeyAsync($"recurring-request:{budgetId.Value}:{actorPersonId}:{clientRequestId}", ct);

    /// <inheritdoc />
    public Task LockAsync(Guid recurringExpenseId, CancellationToken ct) => LockKeyAsync($"recurring:{recurringExpenseId}", ct);

    /// <inheritdoc />
    public async Task<RecurringExpense?> FindByRequestAsync(BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct)
        => await dbContext.RecurringExpenses.AsNoTracking().FirstOrDefaultAsync(
            r => r.BudgetId == budgetId && r.AddedByPersonId == actorPersonId && r.ClientRequestId == clientRequestId, ct);

    /// <inheritdoc />
    public async Task<RecurringExpense?> GetAsync(RecurringExpenseId id, BudgetId budgetId, CancellationToken ct)
        => await dbContext.RecurringExpenses.FirstOrDefaultAsync(r => r.Id == id && r.BudgetId == budgetId, ct);

    private async Task LockKeyAsync(string key, CancellationToken ct)
        => await dbContext.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
}
