namespace DietPlanner.Application.Commands.CreateGoal;

using Shared.Abstractions.Cqrs;

/// <summary>
/// Creates the caller's nutrition goal; fails if one already exists. Returns the new goal's id.
/// </summary>
/// <param name="PersonId">Person identifier of the caller; the command only touches this user's data.</param>
/// <param name="DailyCalorieTarget">Daily energy target in kcal, or <see langword="null"/> to leave it unset.</param>
/// <param name="ProteinGrams">Daily protein target in grams, or <see langword="null"/>.</param>
/// <param name="CarbsGrams">Daily carbohydrate target in grams, or <see langword="null"/>.</param>
/// <param name="FatGrams">Daily fat target in grams, or <see langword="null"/>.</param>
/// <param name="FiberGrams">Daily fibre target in grams, or <see langword="null"/>.</param>
/// <param name="PlanStartDate">First day of the plan, or <see langword="null"/> for today.</param>
public sealed record CreateGoalCommand(
    Guid PersonId,
    int? DailyCalorieTarget,
    decimal? ProteinGrams,
    decimal? CarbsGrams,
    decimal? FatGrams,
    decimal? FiberGrams,
    DateOnly? PlanStartDate = null) : ICommand<Guid>;
