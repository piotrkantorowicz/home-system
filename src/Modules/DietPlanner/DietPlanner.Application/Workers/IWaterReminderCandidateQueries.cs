namespace DietPlanner.Application.Workers;

internal interface IWaterReminderCandidateQueries
{
    /// <summary>
    /// People with water reminders on who track water and are still below their saved target of the
    /// current day in the reminder time zone; without saved water settings there is no target to reach.
    /// Window/interval filtering is performed in the job.
    /// </summary>
    Task<IReadOnlyList<WaterReminderCandidate>> GetCandidatesAsync(
        DateTime nowUtc, CancellationToken ct);
}
