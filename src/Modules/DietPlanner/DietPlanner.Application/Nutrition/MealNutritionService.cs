namespace DietPlanner.Application.Nutrition;

using DietPlanner.Application.Persistence;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Services;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class MealNutritionService(IDietPlannerReadDbContext dbContext) : IMealNutritionService
{
    private static readonly Func<MealEntry, MealNutritionSource> ToSource = MealNutritionSource.FromEntry.Compile();

    public async Task<IReadOnlyList<NutritionInfo>> GetAsync(
        IReadOnlyList<MealNutritionSource> meals, CancellationToken ct)
    {
        List<MealNutritionSource> live = meals.Where(m => m.KeptNutrition is null).ToList();
        Dictionary<RecipeId, RecipeSource> recipes = await LoadRecipesAsync(live, ct);
        Dictionary<ProductId, ProductSource> products = await LoadProductsAsync(live, recipes, ct);

        return [.. meals.Select(m => m.KeptNutrition ?? Calculate(m, recipes, products))];
    }

    public async Task KeepEatenFiguresAsync(IReadOnlyCollection<MealEntry> entries, CancellationToken ct)
    {
        List<MealEntry> missing = entries.Where(e => e.IsEaten && e.EatenNutrition is null).ToList();
        IReadOnlyList<NutritionInfo> figures = await GetAsync(missing.ConvertAll(e => ToSource(e)), ct);

        foreach ((MealEntry entry, NutritionInfo nutrition) in missing.Zip(figures))
            entry.KeepEatenNutrition(nutrition);
    }

    // Query filters are ignored: a deleted recipe or product still counts in the meals that use it.
    private async Task<Dictionary<RecipeId, RecipeSource>> LoadRecipesAsync(
        List<MealNutritionSource> meals, CancellationToken ct)
    {
        List<RecipeId> ids = meals.Select(m => m.EffectiveRecipeId).OfType<RecipeId>().Distinct().ToList();
        if (ids.Count == 0) return [];

        return await dbContext.Recipes
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(r => ids.Contains(r.Id))
            .Select(r => new RecipeSource
            {
                Id = r.Id,
                Servings = r.Servings,
                Ingredients = r.Ingredients
                    .Select(i => new MealNutritionProduct { ProductId = i.ProductId, Amount = i.Amount, Unit = i.Unit })
                    .ToList(),
            })
            .ToDictionaryAsync(r => r.Id, ct);
    }

    private async Task<Dictionary<ProductId, ProductSource>> LoadProductsAsync(
        List<MealNutritionSource> meals, Dictionary<RecipeId, RecipeSource> recipes, CancellationToken ct)
    {
        List<ProductId> ids = recipes.Values.SelectMany(r => r.Ingredients)
            .Concat(meals.SelectMany(m => m.ActualProducts))
            .Select(p => p.ProductId)
            .Distinct()
            .ToList();
        if (ids.Count == 0) return [];

        return await dbContext.Products
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(p => ids.Contains(p.Id))
            .Select(p => new ProductSource
            {
                Id = p.Id,
                Calories = p.Nutrition.Calories,
                Protein = p.Nutrition.Protein,
                Carbs = p.Nutrition.Carbs,
                Fat = p.Nutrition.Fat,
                Fiber = p.Nutrition.Fiber,
                DensityGramsPerMl = p.DensityGramsPerMl,
                GramPerPiece = p.GramPerPiece,
            })
            .ToDictionaryAsync(p => p.Id, ct);
    }

    private static NutritionInfo Calculate(
        MealNutritionSource meal,
        Dictionary<RecipeId, RecipeSource> recipes,
        Dictionary<ProductId, ProductSource> products)
    {
        NutritionInfo total = NutritionInfo.Zero;

        if (meal.EffectiveRecipeId is { } recipeId
            && recipes.TryGetValue(recipeId, out RecipeSource? recipe)
            && recipe.Servings > 0)
        {
            total = Sum(recipe.Ingredients, meal.Servings / recipe.Servings, products);
        }

        return meal.Status == MealEntryStatus.Modified
            ? total.Add(Sum(meal.ActualProducts, 1m, products))
            : total;
    }

    private static NutritionInfo Sum(
        List<MealNutritionProduct> lines, decimal multiplier, Dictionary<ProductId, ProductSource> products)
    {
        NutritionInfo total = NutritionInfo.Zero;
        foreach (MealNutritionProduct line in lines)
        {
            if (!products.TryGetValue(line.ProductId, out ProductSource? product)) continue;

            decimal grams = UnitConverter.ConvertToGrams(
                line.Amount, line.Unit, product.DensityGramsPerMl, product.GramPerPiece);
            decimal factor = grams / 100m * multiplier;

            total = total.Add(new NutritionInfo(
                (product.Calories ?? 0) * factor,
                (product.Protein ?? 0) * factor,
                (product.Carbs ?? 0) * factor,
                (product.Fat ?? 0) * factor,
                (product.Fiber ?? 0) * factor));
        }

        return total;
    }

    private sealed class RecipeSource
    {
        public RecipeId Id { get; init; } = default!;
        public int Servings { get; init; }
        public List<MealNutritionProduct> Ingredients { get; init; } = [];
    }

    private sealed class ProductSource
    {
        public ProductId Id { get; init; } = default!;
        public decimal? Calories { get; init; }
        public decimal? Protein { get; init; }
        public decimal? Carbs { get; init; }
        public decimal? Fat { get; init; }
        public decimal? Fiber { get; init; }
        public decimal? DensityGramsPerMl { get; init; }
        public decimal? GramPerPiece { get; init; }
    }
}
