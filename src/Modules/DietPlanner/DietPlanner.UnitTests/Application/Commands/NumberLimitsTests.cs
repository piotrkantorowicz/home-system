namespace DietPlanner.UnitTests.Application.Commands;

using DietPlanner.Application.Commands.CreateMealEntry;
using DietPlanner.Application.Commands.CreateProduct;
using DietPlanner.Application.Commands.CreateRecipe;
using DietPlanner.Application.Commands.OverrideMealEntry;
using DietPlanner.Application.Commands.UpdateMealEntry;
using DietPlanner.Application.Commands.UpdateProduct;
using DietPlanner.Application.Commands.UpdateRecipe;
using DietPlanner.Domain;

/// <summary>Every number a user types in is accepted at its limit and refused just above it, on create and update alike.</summary>
public sealed class NumberLimitsTests
{
    /// <summary>Nothing is refused at the limit.</summary>
    [Fact]
    public void AtTheLimit_IsAccepted()
        => Errors(0m).ShouldBeEmpty();

    /// <summary>Each field is refused above its limit, under its own name.</summary>
    [Fact]
    public void AboveTheLimit_IsRefusedOnTheField()
    {
        string[] product = ["Calories", "Protein", "Carbs", "Fat", "Fiber", "DensityGramsPerMl", "GramPerPiece"];
        string[] recipe = ["Servings", "Ingredients[0].Amount"];

        Errors(1m).ShouldBe([.. product, .. product, .. recipe, .. recipe, "Servings", "Servings", "ActualProducts[0].Amount"]);
    }

    private static List<string> Errors(decimal above)
    {
        var id = Guid.CreateVersion7();
        decimal macro = InputLimits.MaxMacroGramsPer100g + above;
        decimal calories = InputLimits.MaxCaloriesPer100g + above;
        decimal density = InputLimits.MaxDensityGramsPerMl + above;
        decimal piece = InputLimits.MaxGramPerPiece + above;
        decimal meal = InputLimits.MaxMealServings + above;
        int servings = InputLimits.MaxRecipeServings + (int)above;
        List<CreateRecipeIngredientRequest> ingredients = [new(id, InputLimits.MaxAmount + above, "g")];

        return
        [
            .. new CreateProductCommandValidator().Validate(new CreateProductCommand(
                "Oats", calories, macro, macro, macro, macro, "g", density, piece, null, "user-1")).Select(e => e.PropertyName),
            .. new UpdateProductCommandValidator().Validate(new UpdateProductCommand(
                id, "Oats", calories, macro, macro, macro, macro, "g", density, piece, null, "user-1")).Select(e => e.PropertyName),
            .. new CreateRecipeCommandValidator().Validate(new CreateRecipeCommand(
                "Porridge", null, null, servings, null, ingredients, null, "user-1")).Select(e => e.PropertyName),
            .. new UpdateRecipeCommandValidator().Validate(new UpdateRecipeCommand(
                id, "Porridge", null, null, servings, null, ingredients, null, "user-1")).Select(e => e.PropertyName),
            .. new CreateMealEntryCommandValidator().Validate(new CreateMealEntryCommand(
                id, new DateOnly(2026, 10, 1), id, id, meal, null, null, null, "user-1")).Select(e => e.PropertyName),
            .. new UpdateMealEntryCommandValidator().Validate(new UpdateMealEntryCommand(
                id, id, new DateOnly(2026, 10, 1), id, id, meal, null, null, null, "user-1")).Select(e => e.PropertyName),
            .. new OverrideMealEntryCommandValidator().Validate(new OverrideMealEntryCommand(
                id, id, null, [new ActualProductInput(id, InputLimits.MaxAmount + above, "g")], "user-1")).Select(e => e.PropertyName),
        ];
    }
}
