namespace Budget.Infrastructure.Persistence.Repositories;

using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.Entities;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class IncomeRepository(BudgetDbContext dbContext) : IIncomeRepository
{
    public async Task AddAsync(Income income, CancellationToken ct)
        => await dbContext.Incomes.AddAsync(income, ct);

    public Task LockRequestAsync(BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct)
        => LockAsync($"income-request:{budgetId.Value}:{actorPersonId}:{clientRequestId}", ct);

    public Task LockIncomeAsync(Guid incomeId, CancellationToken ct) => LockAsync($"income:{incomeId}", ct);

    public async Task<IncomeRevision?> FindRevisionByRequestAsync(
        BudgetId budgetId, Guid actorPersonId, Guid clientRequestId, CancellationToken ct)
        => await dbContext.IncomeRevisions.AsNoTracking().FirstOrDefaultAsync(
            r => r.BudgetId == budgetId && r.ActorPersonId == actorPersonId && r.ClientRequestId == clientRequestId, ct);

    public async Task<Income?> GetAsync(IncomeId id, BudgetId budgetId, CancellationToken ct)
        => await dbContext.Incomes.FirstOrDefaultAsync(i => i.Id == id && i.BudgetId == budgetId, ct);

    private async Task LockAsync(string key, CancellationToken ct)
        => await dbContext.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
}
