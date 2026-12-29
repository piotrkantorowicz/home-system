namespace DietPlanner.Application.ImportPlanning;

using DietPlanner.Application.Commands.PreviewImport;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.OperationReceipts;
using DietPlanner.Application.Persistence;
using DietPlanner.Application.Queries.SearchRecipes;
using DietPlanner.Domain.Aggregates;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// Describes a strict <see cref="ResolvedImport"/> for review and fingerprints it. Preview and
/// execution both build it, so execution can prove it is about to write exactly what was previewed.
/// </summary>
internal sealed class ImportPreviewBuilder(IDietPlannerReadDbContext db)
{
    public async Task<ImportPreviewDto> BuildAsync(
        ResolvedImport resolved, ImportDto import, string userId, Guid personId, bool appendToOccupiedSlots, CancellationToken ct)
    {
        var issues = resolved.Issues.Select(i => new PreviewIssueDto(i.Severity, i.Category, i.Path, i.Item, i.Message, i.Resolution)).ToList();
        var summary = new ValidationSummaryDto(
            issues.Count(i => i.Severity == ImportPlanResolver.Error),
            issues.Count(i => i.Severity == ImportPlanResolver.Warning),
            issues.Count(i => i.Severity == ImportPlanResolver.Info));
        bool canExecute = summary.Errors == 0;

        var newRecipeIds = resolved.Recipes.Where(r => r.IsNew).Select(r => r.Id).ToHashSet();
        var slotOrder = resolved.Schedule?.Slots.ToDictionary(s => s.Name, s => s.SortOrder, StringComparer.OrdinalIgnoreCase) ?? [];
        var days = resolved.Meals
            .GroupBy(m => m.Date)
            .OrderBy(g => g.Key)
            .Select(g => new PreviewDayDto(g.Key, [.. g
                .OrderBy(m => slotOrder.GetValueOrDefault(m.SlotName, int.MaxValue))
                .Select(m => new PreviewMealDto(m.SlotName, m.RecipeName, m.Servings, newRecipeIds.Contains(m.RecipeId)))]))
            .ToList();

        var products = resolved.Products.Select(p => new PreviewCatalogItemDto(p.Definition.Name, p.IsNew, p.IsNew ? null : p.Id.Value)).ToList();
        var recipes = resolved.Recipes.Select(r => new PreviewCatalogItemDto(r.Definition.Name, r.IsNew, r.IsNew ? null : r.Id.Value)).ToList();

        var counts = canExecute
            ? new ImportPlanDto(
                products.Count(p => p.IsNew), products.Count(p => !p.IsNew),
                recipes.Count(r => r.IsNew), recipes.Count(r => !r.IsNew),
                resolved.Meals.Count)
            : null;

        var (unknownNutrition, storedProducts) = await ProductsWithUnknownNutritionAsync(resolved, userId, ct);
        var plannedRecipeIds = resolved.Meals.Select(m => m.RecipeId).ToHashSet();

        // Everything execution depends on: who, which policy, which file, and how it resolved today.
        var fingerprint = OperationReplay.Hash(new
        {
            UserId = userId,
            PersonId = personId,
            AppendToOccupiedSlots = appendToOccupiedSlots,
            Import = import,
            Products = products,
            Recipes = recipes,
            // New items get fresh ids on every resolution, so they are identified by name; reused ones by id.
            Meals = resolved.Meals.Select(m => new
            {
                m.Date,
                m.SlotName,
                m.RecipeName,
                ExistingRecipe = newRecipeIds.Contains(m.RecipeId) ? (Guid?)null : m.RecipeId.Value,
                m.Servings,
                m.Notes,
            }),
            Issues = issues,
            // Reused items are bound by content too: an edit between preview and execute needs a new preview.
            StoredRecipes = resolved.CatalogRecipes
                .Where(r => plannedRecipeIds.Contains(r.Id))
                .OrderBy(r => r.Id.Value)
                .Select(r => new { Id = r.Id.Value, r.UpdatedAt }),
            StoredProducts = storedProducts.Select(p => new { Id = p.Id.Value, p.UpdatedAt }),
        });

        return new ImportPreviewDto(canExecute, summary, issues, counts, days, products, recipes, unknownNutrition, fingerprint);
    }

    /// <returns>Names of planned products without full nutrition, and the stored products the planned meals use.</returns>
    private async Task<(IReadOnlyList<string> Unknown, IReadOnlyList<Product> Stored)> ProductsWithUnknownNutritionAsync(
        ResolvedImport resolved, string userId, CancellationToken ct)
    {
        var plannedRecipeIds = resolved.Meals.Select(m => m.RecipeId).ToHashSet();
        var usedIds = resolved.Recipes
            .Where(r => plannedRecipeIds.Contains(r.Id))
            .SelectMany(r => r.UsedProductIds)
            .Concat(resolved.CatalogRecipes.Where(r => plannedRecipeIds.Contains(r.Id)).SelectMany(r => r.Ingredients.Select(i => i.ProductId)))
            .ToHashSet();

        var newProducts = resolved.Products.Where(p => p.IsNew).ToDictionary(p => p.Id);
        var unknown = newProducts.Values
            .Where(p => usedIds.Contains(p.Id))
            .Where(p => p.Definition.CaloriesPer100g is null || p.Definition.ProteinPer100g is null
                || p.Definition.CarbsPer100g is null || p.Definition.FatPer100g is null)
            .Select(p => p.Definition.Name)
            .ToList();

        var storedIds = usedIds.Where(id => !newProducts.ContainsKey(id)).ToList();
        // Deleted products count too: a stored recipe can still contain one.
        IReadOnlyList<Product> stored = storedIds.Count > 0
            ? [.. (await db.Products.AsNoTracking().IgnoreQueryFilters().Where(p => storedIds.Contains(p.Id)).ToListAsync(ct)).OrderBy(p => p.Id.Value)]
            : [];
        unknown.AddRange(stored
            .Where(p => p.Nutrition.Calories is null || p.Nutrition.Protein is null || p.Nutrition.Carbs is null || p.Nutrition.Fat is null)
            .Select(p => RecipeDtoMapper.NameOf(p, userId)));

        return ([.. unknown.Order(NameText.Order)], stored);
    }
}
