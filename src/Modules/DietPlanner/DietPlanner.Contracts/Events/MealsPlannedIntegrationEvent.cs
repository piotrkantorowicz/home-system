namespace DietPlanner.Contracts.Events;

using Shared.Abstractions.Messaging;

/// <summary>
/// Published when a household member has planned one or more meals for another member and has planned nothing more for
/// a short while. Consumed by Notifications to tell the person the meals are for. It names no recipe: one can be
/// private to the planner.
/// </summary>
/// <param name="EventId">Unique identity of this occurrence; consumers de-duplicate on it.</param>
/// <param name="OccurredAt">When the event was raised, UTC.</param>
/// <param name="UserId">Auth subject of the person the meals are for.</param>
/// <param name="Locale">The person's locale (e.g. <c>en</c>, <c>pl</c>) for rendering the notification text.</param>
/// <param name="PlannedByName">Display name of the member who planned the meals.</param>
/// <param name="MealCount">How many meals were planned.</param>
/// <param name="FirstDate">Day of the earliest of them.</param>
/// <param name="LastDate">Day of the latest of them; the same as <paramref name="FirstDate"/> for a single day.</param>
public sealed record MealsPlannedIntegrationEvent(
    Guid EventId,
    DateTime OccurredAt,
    string UserId,
    string Locale,
    string PlannedByName,
    int MealCount,
    DateOnly FirstDate,
    DateOnly LastDate) : IIntegrationEvent;
