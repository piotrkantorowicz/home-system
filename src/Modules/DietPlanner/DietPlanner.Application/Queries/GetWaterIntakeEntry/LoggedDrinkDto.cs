namespace DietPlanner.Application.Queries.GetWaterIntakeEntry;

/// <summary>
/// One logged drink with the day it counts towards.
/// </summary>
/// <param name="Date">The calendar day.</param>
/// <param name="AmountMl">Volume in millilitres.</param>
/// <param name="Note">Optional free-text note.</param>
public sealed record LoggedDrinkDto(DateOnly Date, int AmountMl, string? Note);
