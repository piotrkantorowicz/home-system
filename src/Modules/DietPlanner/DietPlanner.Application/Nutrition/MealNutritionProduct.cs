namespace DietPlanner.Application.Nutrition;

using DietPlanner.Domain.ValueObjects;

/// <summary>An amount of one product inside a meal.</summary>
internal sealed class MealNutritionProduct
{
    public ProductId ProductId { get; init; } = default!;
    public decimal Amount { get; init; }
    public string Unit { get; init; } = default!;
}
