namespace DietPlanner.Application.Queries.GetShoppingList;

using DietPlanner.Application.Households;
using DietPlanner.Application.Persistence;
using DietPlanner.Application.Shopping;
using DietPlanner.Domain.Ledgers;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class GetShoppingListQueryHandler(
    IDietPlannerReadDbContext dbContext,
    HouseholdRosterProvider households,
    ShoppingNeeds shoppingNeeds) : IQueryHandler<GetShoppingListQuery, IReadOnlyList<ShoppingListItemDto>>
{
    public async Task<IReadOnlyList<ShoppingListItemDto>> HandleAsync(
        GetShoppingListQuery query, CancellationToken ct = default)
    {
        HouseholdRoster roster = await households.GetAsync(query.PersonId, query.AuthSubject, ct);
        var needs = await shoppingNeeds.LoadAsync(roster, query.PersonId, query.AuthSubject, query.From, query.To, ct);
        if (needs.Count == 0) return [];

        var scopeId = roster.ScopeId;
        var rangeFrom = ShoppingCheck.Bound(query.From, DateOnly.MinValue);
        var rangeTo = ShoppingCheck.Bound(query.To, DateOnly.MaxValue);
        var checkedRows = (await dbContext.ShoppingChecks
            .AsNoTracking()
            .Where(c => c.ScopeId == scopeId && c.RangeFrom == rangeFrom && c.RangeTo == rangeTo)
            .Select(c => new { c.ProductId, c.Unit, c.CheckedAmount })
            .ToListAsync(ct))
            .ToDictionary(c => (c.ProductId, c.Unit), c => c.CheckedAmount);

        return needs
            .Where(row => row.Value.ToEat > 0)
            .Select(row =>
            {
                var need = row.Value;
                var isTicked = checkedRows.TryGetValue(row.Key, out var covered);
                return new ShoppingListItemDto(
                    row.Key.ProductId.Value,
                    need.ProductName,
                    need.Total,
                    row.Key.Unit,
                    isTicked && (covered is null || need.IsCoveredBy(covered.Value)),
                    covered is { } amount ? need.LeftOf(amount) : null,
                    need.EatenTotal,
                    need.Hidden);
            })
            .OrderBy(item => item.ProductName, NameText.Order)
            .ThenBy(item => item.Unit)
            .ThenBy(item => item.ProductId)
            .ToList();
    }
}
