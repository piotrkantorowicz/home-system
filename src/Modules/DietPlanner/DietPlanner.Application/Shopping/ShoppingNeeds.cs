namespace DietPlanner.Application.Shopping;

using DietPlanner.Application.Households;
using DietPlanner.Application.Persistence;
using DietPlanner.Domain.Services;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>Sums what the meals of a household need, for the shopping list and for the ticks on it.</summary>
internal sealed class ShoppingNeeds(IDietPlannerReadDbContext dbContext)
{
    private static readonly Dictionary<(ProductId ProductId, string Unit), ShoppingNeed> Empty = [];

    /// <summary>Loads the needs per product and unit; a product whose meals were all eaten is included.</summary>
    /// <param name="roster">The caller's household.</param>
    /// <param name="personId">Person identifier of the caller.</param>
    /// <param name="authSubject">Auth subject of the caller; decides which recipes count and which products are named.</param>
    /// <param name="from">First day, or <see langword="null"/> for no lower bound.</param>
    /// <param name="to">Last day, or <see langword="null"/> for no upper bound.</param>
    /// <param name="ct">Propagates cancellation to the queries.</param>
    public async Task<IReadOnlyDictionary<(ProductId ProductId, string Unit), ShoppingNeed>> LoadAsync(
        HouseholdRoster roster, Guid personId, string authSubject, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        // The shopping list is a shared household resource (#223): every member's planned meals.
        var personIds = roster.Members.Select(m => m.PersonId).Append(personId).Distinct().ToList();

        var entries = await dbContext.MealEntries
            .AsNoTracking()
            // A snack has no recipe and is already eaten, so nothing is bought for it.
            .Where(me => me.RecipeId != null
                && personIds.Contains(me.PersonId)
                && (from == null || me.Date >= from)
                && (to == null || me.Date <= to))
            .Select(me => new EntryProjection
            {
                RecipeId = me.RecipeId!,
                Servings = me.Servings,
                IsEaten = me.Status != MealEntryStatus.Planned
            })
            .ToListAsync(ct);

        if (entries.Count == 0) return Empty;

        var recipeIds = entries.Select(e => e.RecipeId).Distinct().ToList();

        LibraryAccess library = roster.LibraryAccessFor(authSubject);
        var recipes = (await dbContext.Recipes
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(r => recipeIds.Contains(r.Id))
            .Select(r => new RecipeProjection
            {
                Id = r.Id,
                CreatedByUserId = r.CreatedByUserId,
                Visibility = r.Visibility,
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
            .ToListAsync(ct))
            .Where(r => library.CanShowOnShoppingList(r.CreatedByUserId, r.Visibility))
            .ToDictionary(r => r.Id);

        var productIds = recipes.Values
            .SelectMany(r => r.Ingredients.Select(i => i.ProductId))
            .Distinct()
            .ToList();

        if (productIds.Count == 0) return Empty;

        var products = await dbContext.Products
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(p => productIds.Contains(p.Id))
            .Select(p => new ProductProjection
            {
                Id = p.Id,
                Name = p.Name,
                CreatedByUserId = p.CreatedByUserId,
                Visibility = p.Visibility,
                DefaultUnit = p.DefaultUnit,
                DensityGramsPerMl = p.DensityGramsPerMl,
                GramPerPiece = p.GramPerPiece
            })
            .ToDictionaryAsync(p => p.Id, ct);

        var needs = new Dictionary<(ProductId ProductId, string Unit), ShoppingNeed>();

        foreach (var entry in entries)
        {
            if (!recipes.TryGetValue(entry.RecipeId, out var recipe)) continue;
            if (recipe.Servings <= 0) continue;

            var multiplier = entry.Servings / recipe.Servings;
            if (multiplier <= 0) continue;

            foreach (var ingredient in recipe.Ingredients)
            {
                if (!products.TryGetValue(ingredient.ProductId, out var product)) continue;

                var (amount, unit) = ShoppingUnit.ToRow(
                    ingredient.Amount * multiplier, ingredient.Unit, product.DefaultUnit, product.DensityGramsPerMl, product.GramPerPiece);
                var key = (ingredient.ProductId, unit);
                var need = needs.GetValueOrDefault(key) ?? NothingNeededOf(product, library);
                needs[key] = entry.IsEaten
                    ? need with { Eaten = need.Eaten + amount }
                    : need with { ToEat = need.ToEat + amount };
            }
        }

        return needs;
    }

    private static ShoppingNeed NothingNeededOf(ProductProjection product, LibraryAccess library)
        => library.CanShowOnShoppingList(product.CreatedByUserId, product.Visibility)
            ? new ShoppingNeed(product.Name, 0m, 0m)
            : new ShoppingNeed(LibraryAccess.HiddenProductName, 0m, 0m, Hidden: true);

    private sealed class EntryProjection
    {
        public RecipeId RecipeId { get; init; } = default!;
        public decimal Servings { get; init; }
        public bool IsEaten { get; init; }
    }

    private sealed class RecipeProjection
    {
        public RecipeId Id { get; init; } = default!;
        public string CreatedByUserId { get; init; } = default!;
        public Visibility Visibility { get; init; }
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
        public string CreatedByUserId { get; init; } = default!;
        public Visibility Visibility { get; init; }
        public string DefaultUnit { get; init; } = default!;
        public decimal? DensityGramsPerMl { get; init; }
        public decimal? GramPerPiece { get; init; }
    }
}
