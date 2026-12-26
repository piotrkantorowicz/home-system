namespace DietPlanner.Application.Nutrition;

using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;

/// <summary>
/// The one place that says what a meal entry contributes: the figures kept when it was eaten, or, for a
/// planned meal and an eaten one without kept figures, a calculation from the current recipe and products.
/// </summary>
internal interface IMealNutritionService
{
    /// <summary>Unrounded figures of each meal, in the order given.</summary>
    /// <param name="meals">The meals to resolve.</param>
    /// <param name="ct">Cancellation.</param>
    Task<IReadOnlyList<NutritionInfo>> GetAsync(IReadOnlyList<MealNutritionSource> meals, CancellationToken ct);

    /// <summary>
    /// Stores today's figures on every eaten entry that has none. Call it after changing an entry's status, recipe,
    /// servings or override, before the commit.
    /// </summary>
    /// <param name="entries">Tracked entries with their actual products loaded.</param>
    /// <param name="ct">Cancellation.</param>
    Task KeepEatenFiguresAsync(IReadOnlyCollection<MealEntry> entries, CancellationToken ct);
}
