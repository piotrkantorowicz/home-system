namespace DietPlanner.Application.Queries.GetNutritionSummary;

using Shared.Abstractions.Cqrs;

/// <summary>
/// Aggregates the meals the caller has eaten (Done or Modified) into per-day macro totals over a date range, using actual products for modified meals.
/// </summary>
/// <param name="PersonId">Person identifier of the caller.</param>
/// <param name="From">First day to include, or <see langword="null"/> for no lower bound.</param>
/// <param name="To">Last day to include, or <see langword="null"/> for no upper bound.</param>
public sealed record GetNutritionSummaryQuery(
    Guid PersonId,
    DateOnly? From,
    DateOnly? To) : IQuery<IReadOnlyList<DailyNutritionDto>>;
