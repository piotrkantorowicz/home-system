namespace DietPlanner.Application.Workers;

internal sealed record WeeklySummaryCandidate(
    Guid PersonId,
    TimeZoneInfo TimeZone,
    DayOfWeek WeeklySummaryDayOfWeek,
    TimeOnly WeeklySummaryTimeOfDay,
    DateTime? LastWeeklySummaryAt);
