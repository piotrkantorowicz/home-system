namespace Budget.Infrastructure.Persistence.Repositories;

using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class MonthlyPlanRepository(BudgetDbContext dbContext) : IMonthlyPlanRepository
{
    public async Task LockAsync(BudgetId budgetId, Guid? ownerPersonId, BudgetMonth month, CancellationToken ct)
    {
        var key = $"plan:{budgetId.Value}:{ownerPersonId}:{month}";
        await dbContext.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
    }

    public async Task<MonthlyPlan?> GetAsync(BudgetId budgetId, Guid? ownerPersonId, BudgetMonth month, CancellationToken ct)
    {
        var start = month.Start;
        return await dbContext.MonthlyPlans.FirstOrDefaultAsync(
            p => p.BudgetId == budgetId && p.OwnerPersonId == ownerPersonId && p.MonthStart == start, ct);
    }

    public async Task AddAsync(MonthlyPlan plan, CancellationToken ct)
        => await dbContext.MonthlyPlans.AddAsync(plan, ct);
}
