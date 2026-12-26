namespace DietPlanner.UnitTests.Application.Commands;

using DietPlanner.Application.Commands.CreateMealEntry;
using DietPlanner.Application.Commands.CreateProduct;
using DietPlanner.Application.Commands.CreateRecipe;
using DietPlanner.Application.Commands.OverrideMealEntry;
using DietPlanner.Application.Commands.UpdateMealEntry;
using DietPlanner.Application.Commands.UpdateProduct;
using DietPlanner.Application.Commands.UpdateRecipe;
using DietPlanner.Domain;
using DietPlanner.Domain.Services;

/// <summary>Every number a user types in is accepted at its limit and refused just above it, on create and update alike.</summary>
public sealed class NumberLimitsTests
{
    /// <summary>Nothing is refused at the limit.</summary>
    [Fact]
    public void AtTheLimit_IsAccepted()
        => Errors(0m).ShouldBeEmpty();

    /// <summary>A product cannot be created or edited with a negative number, or a density or piece weight of zero.</summary>
    /// <param name="value">The refused value.</param>
    /// <param name="nutrients">Whether the nutrients are refused as well.</param>
    [Theory]
    [InlineData(-1, true)]
    [InlineData(0, false)]
    public void Product_BelowTheMinimum_IsRefusedOnTheField(int value, bool nutrients)
    {
        string[] expected = nutrients
            ? ["Calories", "Protein", "Carbs", "Fat", "Fiber", "DensityGramsPerMl", "GramPerPiece"]
            : ["DensityGramsPerMl", "GramPerPiece"];
        var create = new CreateProductCommand("Oats", value, value, value, value, value, "g", value, value, null, "user-1");
        var update = new UpdateProductCommand(
            Guid.CreateVersion7(), "Oats", value, value, value, value, value, "g", value, value, null, "user-1");

        new CreateProductCommandValidator().Validate(create).Select(e => e.PropertyName).ShouldBe(expected);
        new UpdateProductCommandValidator().Validate(update).Select(e => e.PropertyName).ShouldBe(expected);
    }

    /// <summary>The highest amount follows the unit; <c>units.ts</c> holds the same numbers.</summary>
    /// <param name="unit">The unit.</param>
    /// <param name="expected">Its highest amount.</param>
    [Theory]
    [InlineData("g", 100_000)]
    [InlineData("kg", 100)]
    [InlineData("oz", 3_527)]
    [InlineData("lb", 220)]
    [InlineData("ml", 100_000)]
    [InlineData("l", 100)]
    [InlineData("cup", 422)]
    [InlineData("tbsp", 6_762)]
    [InlineData("tsp", 20_288)]
    [InlineData("fl oz", 3_381)]
    [InlineData("piece", 1_000)]
    [InlineData("sztuk", 1_000)]
    public void MaxAmount_FollowsTheUnit(string unit, int expected)
        => UnitConverter.MaxAmount(unit).ShouldBe(expected);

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
        List<CreateRecipeIngredientRequest> ingredients = [new(id, UnitConverter.MaxAmount("kg") + above, "kg")];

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
                id, id, null, [new ActualProductInput(id, UnitConverter.MaxAmount("piece") + above, "piece")], "user-1")).Select(e => e.PropertyName),
        ];
    }
}
