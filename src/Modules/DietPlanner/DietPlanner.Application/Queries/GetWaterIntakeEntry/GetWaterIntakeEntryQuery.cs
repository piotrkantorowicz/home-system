namespace DietPlanner.Application.Queries.GetWaterIntakeEntry;

using Shared.Abstractions.Cqrs;

/// <summary>
/// Reads one of the caller's drinks; not-found when it is missing or another person's.
/// </summary>
/// <param name="PersonId">Person identifier of the caller.</param>
/// <param name="Id">The drink.</param>
public sealed record GetWaterIntakeEntryQuery(Guid PersonId, Guid Id) : IQuery<LoggedDrinkDto>;
