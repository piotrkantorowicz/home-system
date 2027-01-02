namespace Budget.Application.Queries.ListCategories;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class ListCategoriesQueryHandler(BudgetAccessService access, IBudgetReadDbContext db)
    : IQueryHandler<ListCategoriesQuery, IReadOnlyList<CategoryDto>>
{
    public async Task<IReadOnlyList<CategoryDto>> HandleAsync(ListCategoriesQuery query, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var budgetId = await db.Budgets.AsNoTracking()
            .Where(b => b.HouseholdId == caller.HouseholdId)
            .Select(b => b.Id)
            .FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Budget", caller.HouseholdId);

        return await db.ReadCategoriesAsync(budgetId, ct);
    }
}
