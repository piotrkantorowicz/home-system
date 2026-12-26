namespace DietPlanner.Infrastructure.Workers;

using DietPlanner.Application.Workers;
using DietPlanner.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

internal sealed class WaterReminderCandidateQueries(
    DietPlannerDbContext dbContext,
    IOptions<DietReminderTickServiceOptions> options)
    : IWaterReminderCandidateQueries
{
    private const string DefaultLocale = "en";

    private readonly TimeZoneInfo _timeZone = TimeZoneInfo.FindSystemTimeZoneById(options.Value.TimeZoneId);

    public async Task<IReadOnlyList<WaterReminderCandidate>> GetCandidatesAsync(
        DateTime nowUtc, CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(nowUtc, _timeZone));

        // Without saved water settings there is no target to reach; the screens say so too.
        var rows = await (
            from settings in dbContext.DietReminderSettings.AsNoTracking()
            where settings.WaterRemindersEnabled
            join state in dbContext.WaterReminderStates.AsNoTracking()
                on settings.PersonId equals state.PersonId into stateJoin
            from state in stateJoin.DefaultIfEmpty()
            join config in dbContext.HydrationConfigs.AsNoTracking()
                on settings.PersonId equals config.PersonId into configJoin
            from config in configJoin.DefaultIfEmpty()
            where config == null
                || (config.TrackWaterIntake
                    && dbContext.WaterIntakes
                        .Where(w => w.PersonId == settings.PersonId && w.Date == today)
                        .Sum(w => w.AmountMl) < config.DailyWaterTargetMl)
            select new
            {
                settings.PersonId,
                settings.WaterReminderIntervalMinutes,
                settings.WaterWindowStart,
                settings.WaterWindowEnd,
                LastAt = state == null ? (DateTime?)null : state.LastWaterReminderAt
            }).ToListAsync(ct);

        return rows
            .Select(r => new WaterReminderCandidate(
                r.PersonId,
                DefaultLocale,
                _timeZone,
                r.WaterReminderIntervalMinutes,
                r.WaterWindowStart,
                r.WaterWindowEnd,
                r.LastAt))
            .ToList();
    }
}
