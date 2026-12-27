namespace DietPlanner.Application.Queries.GetShoppingList;

using DietPlanner.Application.Households;
using DietPlanner.Application.Persistence;
using DietPlanner.Domain.Ledgers;
using DietPlanner.Domain.Services;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class GetShoppingListQueryHandler(
    IDietPlannerReadDbContext dbContext,
    HouseholdRosterProvider households) : IQueryHandler<GetShoppingListQuery, IReadOnlyList<ShoppingListItemDto>>
{

    public async Task<IReadOnlyList<ShoppingListItemDto>> HandleAsync(
        GetShoppingListQuery query, CancellationToken ct = default)
    {
        // The shopping list is a shared household resource (#223): every member's planned meals.
        HouseholdRoster roster = await households.GetAsync(query.PersonId, query.AuthSubject, ct);
        var personIds = roster.Members.Select(m => m.PersonId).Append(query.PersonId).Distinct().ToList();

        var entries = await dbContext.MealEntries
            .AsNoTracking()
            .Where(me => personIds.Contains(me.PersonId)
                && me.Status == MealEntryStatus.Planned
                && (query.From == null || me.Date >= query.From)
                && (query.To == null || me.Date <= query.To))
            .Select(me => new EntryProjection
            {
                RecipeId = me.RecipeId,
                Servings = me.Servings
            })
            .ToListAsync(ct);

        if (entries.Count == 0) return [];

        var recipeIds = entries.Select(e => e.RecipeId).Distinct().ToList();

        var recipes = await dbContext.Recipes
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(r => recipeIds.Contains(r.Id))
            .Select(r => new RecipeProjection
            {
                Id = r.Id,
                Servings = r.Servings,
                Ingredients = r.Ingredients
                    .Select(i => new IngredientProjection
                    {
                        ProductId = i.ProductId,
                        Amount = i.Amount,
                        Unit = i.Unit
                    })
                    .ToList()
            })
            .ToDictionaryAsync(r => r.Id, ct);

        var productIds = recipes.Values
            .SelectMany(r => r.Ingredients.Select(i => i.ProductId))
            .Distinct()
            .ToList();

        if (productIds.Count == 0) return [];

        var products = await dbContext.Products
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(p => productIds.Contains(p.Id))
            .Select(p => new ProductProjection
            {
                Id = p.Id,
                Name = p.Name,
                DefaultUnit = p.DefaultUnit,
                DensityGramsPerMl = p.DensityGramsPerMl,
                GramPerPiece = p.GramPerPiece
            })
            .ToDictionaryAsync(p => p.Id, ct);

        var totals = new Dictionary<(ProductId ProductId, string Unit), decimal>();

        foreach (var entry in entries)
        {
            if (!recipes.TryGetValue(entry.RecipeId, out var recipe)) continue;
            if (recipe.Servings <= 0) continue;

            var multiplier = entry.Servings / recipe.Servings;
            if (multiplier <= 0) continue;

            foreach (var ingredient in recipe.Ingredients)
            {
                if (!products.TryGetValue(ingredient.ProductId, out var product)) continue;

                var (contribution, unit) = ShoppingUnit.ToRow(
                    ingredient.Amount * multiplier, ingredient.Unit, product.DefaultUnit, product.DensityGramsPerMl, product.GramPerPiece);
                var key = (ingredient.ProductId, unit);
                totals[key] = totals.TryGetValue(key, out var current)
                    ? current + contribution
                    : contribution;
            }
        }

        var scopeId = roster.ScopeId;
        var rangeFrom = ShoppingCheck.Bound(query.From, DateOnly.MinValue);
        var rangeTo = ShoppingCheck.Bound(query.To, DateOnly.MaxValue);
        var checkedRows = (await dbContext.ShoppingChecks
            .AsNoTracking()
            .Where(c => c.ScopeId == scopeId && c.RangeFrom == rangeFrom && c.RangeTo == rangeTo)
            .Select(c => new { c.ProductId, c.Unit, c.CheckedAmount })
            .ToListAsync(ct))
            .ToDictionary(c => (c.ProductId, c.Unit), c => c.CheckedAmount);

        return totals
            .Select(kvp =>
            {
                var total = StoredAmount.Round(kvp.Value, 2);
                var isTicked = checkedRows.TryGetValue(kvp.Key, out var bought);
                return new ShoppingListItemDto(
                    kvp.Key.ProductId.Value,
                    products[kvp.Key.ProductId].Name,
                    total,
                    kvp.Key.Unit,
                    isTicked && (bought is null || total <= bought),
                    bought);
            })
            .OrderBy(item => item.ProductName, NameText.Order)
            .ThenBy(item => item.Unit)
            .ToList();
    }

    private sealed class EntryProjection
    {
        public RecipeId RecipeId { get; init; } = default!;
        public decimal Servings { get; init; }
    }

    private sealed class RecipeProjection
    {
        public RecipeId Id { get; init; } = default!;
        public int Servings { get; init; }
        public List<IngredientProjection> Ingredients { get; init; } = [];
    }

    private sealed class IngredientProjection
    {
        public ProductId ProductId { get; init; } = default!;
        public decimal Amount { get; init; }
        public string Unit { get; init; } = default!;
    }

    private sealed class ProductProjection
    {
        public ProductId Id { get; init; } = default!;
        public string Name { get; init; } = default!;
        public string DefaultUnit { get; init; } = default!;
        public decimal? DensityGramsPerMl { get; init; }
        public decimal? GramPerPiece { get; init; }
    }
}
