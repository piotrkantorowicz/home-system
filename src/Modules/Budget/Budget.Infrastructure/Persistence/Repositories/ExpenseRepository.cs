namespace Budget.Infrastructure.Persistence.Repositories;

using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.Entities;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class ExpenseRepository(BudgetDbContext dbContext) : IExpenseRepository
{
    public async Task AddAsync(Expense expense, CancellationToken ct)
        => await dbContext.Expenses.AddAsync(expense, ct);

    public async Task LockRequestAsync(BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct)
    {
        var key = $"expense-request:{budgetId.Value}:{actorPersonId}:{clientRequestId}";
        await dbContext.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
    }

    public async Task LockExpenseAsync(Guid expenseId, CancellationToken ct)
    {
        var key = $"expense:{expenseId}";
        await dbContext.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
    }

    public async Task<ExpenseRevision?> FindRevisionByRequestAsync(
        BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct)
        => await dbContext.ExpenseRevisions.AsNoTracking().FirstOrDefaultAsync(
            r => r.BudgetId == budgetId && r.ActorPersonId == actorPersonId && r.ClientRequestId == clientRequestId, ct);

    public async Task<IReadOnlyList<ExpenseRevision>> FindRevisionsByRequestsAsync(
        BudgetId budgetId, Guid actorPersonId, IReadOnlyCollection<Guid> clientRequestIds, CancellationToken ct)
        => await dbContext.ExpenseRevisions.AsNoTracking()
            .Where(r => r.BudgetId == budgetId && r.ActorPersonId == actorPersonId && clientRequestIds.Contains(r.ClientRequestId))
            .ToListAsync(ct);

    public async Task LockImportScopeAsync(BudgetId budgetId, string importScope, CancellationToken ct)
    {
        var key = $"expense-import:{budgetId.Value}:{importScope}";
        await dbContext.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
    }

    public async Task<bool> AnyImportedAsync(BudgetId budgetId, string importScope, IReadOnlyCollection<string> sourceKeys, CancellationToken ct)
        => await dbContext.Expenses.AnyAsync(
            e => !e.IsVoided && e.BudgetId == budgetId && e.ImportScope == importScope && sourceKeys.Contains(e.ImportSourceKey!), ct);

    public async Task<Expense?> GetAsync(ExpenseId id, BudgetId budgetId, CancellationToken ct)
        => await dbContext.Expenses.Include(e => e.Shares).Include(e => e.Refunds).AsSplitQuery().FirstOrDefaultAsync(e => e.Id == id && e.BudgetId == budgetId, ct);

    /// <inheritdoc />
    public async Task<Refund?> FindRefundByRequestAsync(BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct)
        => await dbContext.Refunds.AsNoTracking().FirstOrDefaultAsync(
            r => r.BudgetId == budgetId && r.AddedByPersonId == actorPersonId && r.ClientRequestId == clientRequestId, ct);
}
