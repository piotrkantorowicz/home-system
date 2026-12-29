namespace DietPlanner.Application.Workers;

internal sealed record WaterReminderCandidate(
    Guid PersonId,
    TimeZoneInfo TimeZone,
    int WaterReminderIntervalMinutes,
    TimeOnly WaterWindowStart,
    TimeOnly WaterWindowEnd,
    DateTime? LastWaterReminderAt);
