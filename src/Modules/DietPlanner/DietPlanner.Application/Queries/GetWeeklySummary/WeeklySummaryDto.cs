namespace DietPlanner.Application.Queries.GetWeeklySummary;

/// <summary>
/// A period's figures; for seven days, the ones the weekly summary notification carries.
/// </summary>
/// <param name="WeekStart">First day of the period.</param>
/// <param name="WeekEnd">Last day of the period.</param>
/// <param name="TotalKcal">Energy consumed over the period, kcal.</param>
/// <param name="TargetKcal">The daily calorie target multiplied by the number of days in the period, kcal; 0 when no target is set.</param>
/// <param name="AvgWaterLiters">Average daily water intake, litres.</param>
/// <param name="WeightDeltaKg">Weight change from the first to the last weigh-in of the period, kilograms; <see langword="null"/> without two weigh-ins.</param>
/// <param name="MealsCompleted">Planned meals marked done or modified.</param>
/// <param name="MealsPlanned">Planned meals in the period.</param>
public sealed record WeeklySummaryDto(
    DateOnly WeekStart,
    DateOnly WeekEnd,
    int TotalKcal,
    int TargetKcal,
    decimal AvgWaterLiters,
    decimal? WeightDeltaKg,
    int MealsCompleted,
    int MealsPlanned);
