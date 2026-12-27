namespace DietPlanner.Application.Commands.CreateRecipe;

using DietPlanner.Domain.Services;
using Shared.Abstractions.Cqrs;

/// <summary>Ingredient-line rules shared by create and update, so a recipe cannot be edited into a state create rejects.</summary>
internal static class RecipeIngredientRules
{
    public const int MaxIngredients = 100;

    public static IEnumerable<ValidationError> Validate(IReadOnlyList<CreateRecipeIngredientRequest> ingredients)
    {
        if (ingredients.Count == 0)
            yield return new ValidationError("Ingredients", "Recipe must have at least one ingredient.");
        if (ingredients.Count > MaxIngredients)
            yield return new ValidationError("Ingredients", $"Recipe must not have more than {MaxIngredients} ingredients.");

        var listed = new HashSet<Guid>();
        for (var i = 0; i < ingredients.Count; i++)
        {
            var ingredient = ingredients[i];
            if (!listed.Add(ingredient.ProductId))
                yield return new ValidationError($"Ingredients[{i}].ProductId", "A recipe can list a product only once. Put the whole amount on one line.");
            if (ingredient.Amount <= 0)
                yield return new ValidationError($"Ingredients[{i}].Amount", "Ingredient amount must be positive.");
            else if (ingredient.Unit is not null && ingredient.Amount > UnitConverter.MaxAmount(ingredient.Unit))
                yield return new ValidationError(
                    $"Ingredients[{i}].Amount", $"Ingredient amount must not exceed {UnitConverter.MaxAmount(ingredient.Unit)} {ingredient.Unit}.");
            if (string.IsNullOrWhiteSpace(ingredient.Unit) || !UnitConverter.IsValidUnit(ingredient.Unit))
                yield return new ValidationError($"Ingredients[{i}].Unit", $"Unit must be one of: {string.Join(", ", UnitConverter.GetSupportedUnits())}.");
        }
    }
}
