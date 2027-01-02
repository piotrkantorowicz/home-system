namespace Budget.Infrastructure.Persistence.Repositories;

using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class BudgetCategoryRepository(BudgetDbContext dbContext) : IBudgetCategoryRepository
{
    public async Task<BudgetCategory?> GetAsync(BudgetId budgetId, ExpenseCategoryCode code, CancellationToken ct)
        => await dbContext.BudgetCategories.FirstOrDefaultAsync(c => c.BudgetId == budgetId && c.Code == code, ct);

    public async Task AddAsync(BudgetCategory category, CancellationToken ct)
        => await dbContext.BudgetCategories.AddAsync(category, ct);
}
