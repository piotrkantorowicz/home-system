namespace DietPlanner.Application.Queries.GetWeeklySummary;

using Shared.Abstractions.Cqrs;

/// <summary>
/// Computes the figures of the weekly summary notification for any period, on demand.
/// </summary>
/// <param name="PersonId">Person identifier of the caller.</param>
/// <param name="WeekStart">First day of the period, included.</param>
/// <param name="WeekEnd">Last day of the period, included.</param>
public sealed record GetWeeklySummaryQuery(
    Guid PersonId,
    DateOnly WeekStart,
    DateOnly WeekEnd) : IQuery<WeeklySummaryDto>;
