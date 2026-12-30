namespace DietPlanner.Application.Queries.SearchRecipes;

using DietPlanner.Application.Households;
using DietPlanner.Application.Images;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Services;
using DietPlanner.Domain.ValueObjects;

/// <summary>Maps a recipe to its DTO with calculated nutrition, so the recipe list and the recipe page show the same figures.</summary>
internal static class RecipeDtoMapper
{
    /// <summary>Maps a recipe loaded with its ingredients.</summary>
    /// <param name="recipe">The recipe, with ingredients.</param>
    /// <param name="products">The ingredients' products by id; a missing one is named "Unknown" and adds no nutrition, another person's private one is named "Private product".</param>
    /// <param name="access">The caller's library access, for ownership and edit rights.</param>
    public static RecipeDto ToDto(Recipe recipe, Dictionary<ProductId, Product> products, LibraryAccess access)
    {
        decimal calories = 0, protein = 0, carbs = 0, fat = 0, fiber = 0;
        foreach (var ingredient in recipe.Ingredients)
        {
            if (!products.TryGetValue(ingredient.ProductId, out var product)) continue;
            var factor = UnitConverter.ConvertToGrams(
                ingredient.Amount, ingredient.Unit, product.DensityGramsPerMl, product.GramPerPiece) / 100m;
            calories += (product.Nutrition.Calories ?? 0) * factor;
            protein += (product.Nutrition.Protein ?? 0) * factor;
            carbs += (product.Nutrition.Carbs ?? 0) * factor;
            fat += (product.Nutrition.Fat ?? 0) * factor;
            fiber += (product.Nutrition.Fiber ?? 0) * factor;
        }

        var servings = Math.Max(recipe.Servings, 1);
        return new RecipeDto(
            recipe.Id.Value, recipe.Name, recipe.Description, recipe.Instructions,
            recipe.Servings, recipe.PrepTimeMinutes, recipe.CreatedByUserId, recipe.CreatedAt,
            recipe.UpdatedAt, recipe.CreatedByUserId == access.CallerSubject,
            recipe.Visibility.ToString(), access.CanEdit(recipe.CreatedByUserId, recipe.Visibility),
            recipe.Ingredients.Select(i => new RecipeIngredientDto(
                i.Id.Value, i.ProductId.Value,
                NameOf(products.GetValueOrDefault(i.ProductId), access.CallerSubject), i.Amount, i.Unit)).ToList(),
            new NutritionDto(calories / servings, protein / servings, carbs / servings, fat / servings, fiber / servings),
            new NutritionDto(calories, protein, carbs, fat, fiber),
            RecipeImageDto.From(recipe.Image));
    }

    /// <summary>The name of an ingredient's product as the caller may see it.</summary>
    /// <param name="product">The product, or <see langword="null"/> when it is missing.</param>
    /// <param name="callerSubject">Auth subject of the caller.</param>
    public static string NameOf(Product? product, string callerSubject)
        => product switch
        {
            null => "Unknown",
            { Visibility: Visibility.Private } when product.CreatedByUserId != callerSubject => LibraryAccess.HiddenProductName,
            _ => product.Name,
        };
}
