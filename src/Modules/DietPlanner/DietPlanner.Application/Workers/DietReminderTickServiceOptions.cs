namespace DietPlanner.Application.Workers;

/// <summary>
/// Tuning for the hosted service that runs the reminder jobs (meal, water, weekly summary, planned meals), bound
/// from the <c>DietPlanner:DietReminderTick</c> configuration section.
/// </summary>
public sealed class DietReminderTickServiceOptions
{
    /// <summary>Configuration section the options bind from.</summary>
    public const string SectionName = "DietPlanner:DietReminderTick";
    /// <summary>Whether the service ticks at all; integration tests turn it off.</summary>
    public bool Enabled { get; init; } = true;
    /// <summary>Seconds between ticks; clamped to at least 1.</summary>
    public int TickIntervalSeconds { get; init; } = 60;
    /// <summary>
    /// Seconds without another meal by the same planner before the person the meals are for is told, so that a copied
    /// week becomes one message.
    /// </summary>
    public int PlannedMealsQuietSeconds { get; init; } = 120;
    /// <summary>
    /// IANA time zone the reminder times of day (meal times, water window, weekly summary) are read
    /// in. One zone for every user.
    /// </summary>
    // App-wide by design for now; per-user zone synced from the browser is #414.
    public string TimeZoneId { get; init; } = "Europe/Warsaw";
}
