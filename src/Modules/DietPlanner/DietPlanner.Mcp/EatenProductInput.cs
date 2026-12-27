namespace DietPlanner.Mcp;

using System.ComponentModel;
using DietPlanner.Domain.Services;

/// <summary>
/// One product actually eaten, in a meal override.
/// </summary>
/// <param name="ProductId">A product the caller can see, from <c>search_products</c> or <c>create_product</c>, or one already recorded on the meal and not deleted.</param>
/// <param name="Amount">Quantity eaten; must be positive.</param>
/// <param name="Unit">Unit of the amount, one of <see cref="UnitConverter.SupportedUnitList"/>.</param>
public sealed record EatenProductInput(
    [property: Description("A product the caller can see, from search_products or create_product, or one already recorded on this meal, from actualProducts in get_meal_entries, unless it was deleted.")] Guid ProductId,
    [property: Description("Quantity eaten; must be positive.")] decimal Amount,
    [property: Description("Unit of the amount, one of: " + UnitConverter.SupportedUnitList + ".")] string Unit);
