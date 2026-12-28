namespace DietPlanner.Infrastructure.Workers;

using DietPlanner.Application.Nutrition;
using DietPlanner.Application.Workers;
using DietPlanner.Domain.ValueObjects;
using DietPlanner.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

internal sealed class WeeklySummaryCandidateQueries(
    DietPlannerDbContext dbContext,
    IMealNutritionService nutrition,
    IOptions<DietReminderTickServiceOptions> options)
    : IWeeklySummaryCandidateQueries
{
    private const string DefaultLocale = "en";
    private const decimal MlPerLiter = 1000m;
    private const int DaysInWeek = 7;

    private readonly TimeZoneInfo _timeZone = TimeZoneInfo.FindSystemTimeZoneById(options.Value.TimeZoneId);

    public async Task<IReadOnlyList<WeeklySummaryCandidate>> GetCandidatesAsync(CancellationToken ct)
    {
        var rows = await (
            from settings in dbContext.DietReminderSettings.AsNoTracking()
            where settings.WeeklySummaryEnabled
            join state in dbContext.WeeklySummaryStates.AsNoTracking()
                on settings.PersonId equals state.PersonId into stateJoin
            from state in stateJoin.DefaultIfEmpty()
            select new
            {
                settings.PersonId,
                settings.WeeklySummaryDayOfWeek,
                settings.WeeklySummaryTimeOfDay,
                LastAt = state == null ? (DateTime?)null : state.LastWeeklySummaryAt
            }).ToListAsync(ct);

        return rows
            .Select(r => new WeeklySummaryCandidate(
                r.PersonId,
                DefaultLocale,
                _timeZone,
                r.WeeklySummaryDayOfWeek,
                r.WeeklySummaryTimeOfDay,
                r.LastAt))
            .ToList();
    }

    public async Task<WeeklyStats> GetStatsAsync(
        Guid personId, DateOnly weekStart, DateOnly weekEnd, CancellationToken ct)
    {
        int targetKcal = await ComputeTargetKcalAsync(personId, ct);
        KcalResult kcalResult = await ComputeTotalKcalAndCountsAsync(personId, weekStart, weekEnd, ct);
        decimal avgWaterLiters = await ComputeAvgWaterLitersAsync(personId, weekStart, weekEnd, ct);
        decimal? weightDeltaKg = await ComputeWeightDeltaAsync(personId, weekStart, weekEnd, ct);

        return new WeeklyStats(
            TotalKcal: kcalResult.TotalKcal,
            TargetKcal: targetKcal,
            AvgWaterLiters: avgWaterLiters,
            WeightDeltaKg: weightDeltaKg,
            MealsCompleted: kcalResult.MealsCompleted,
            MealsPlanned: kcalResult.MealsPlanned);
    }

    private async Task<int> ComputeTargetKcalAsync(Guid personId, CancellationToken ct)
    {
        int? goal = await dbContext.UserGoals
            .AsNoTracking()
            .Where(g => g.PersonId == personId)
            .Select(g => g.DailyCalorieTarget)
            .FirstOrDefaultAsync(ct);

        return (int)Math.Min((long)(goal ?? 0) * DaysInWeek, int.MaxValue);
    }

    private async Task<decimal> ComputeAvgWaterLitersAsync(
        Guid personId, DateOnly weekStart, DateOnly weekEnd, CancellationToken ct)
    {
        int totalMl = await dbContext.WaterIntakes
            .AsNoTracking()
            .Where(w => w.PersonId == personId
                && w.Date >= weekStart
                && w.Date <= weekEnd)
            .SumAsync(w => w.AmountMl, ct);

        return Math.Round(totalMl / MlPerLiter / DaysInWeek, 2);
    }

    private async Task<decimal?> ComputeWeightDeltaAsync(
        Guid personId, DateOnly weekStart, DateOnly weekEnd, CancellationToken ct)
    {
        List<decimal> weights = await dbContext.WeightEntries
            .AsNoTracking()
            .Where(w => w.PersonId == personId
                && w.Date >= weekStart
                && w.Date <= weekEnd)
            .OrderBy(w => w.Date)
            .Select(w => w.WeightKg)
            .ToListAsync(ct);

        if (weights.Count < 2) return null;

        return Math.Round(weights[weights.Count - 1] - weights[0], 2);
    }

    private async Task<KcalResult> ComputeTotalKcalAndCountsAsync(
        Guid personId, DateOnly weekStart, DateOnly weekEnd, CancellationToken ct)
    {
        List<MealNutritionSource> entries = await dbContext.MealEntries
            .AsNoTracking()
            .Where(me => me.PersonId == personId
                && me.Date >= weekStart
                && me.Date <= weekEnd)
            .Select(MealNutritionSource.FromEntry)
            .ToListAsync(ct);

        List<MealNutritionSource> eaten = entries.Where(e => e.IsEaten).ToList();
        IReadOnlyList<NutritionInfo> figures = await nutrition.GetAsync(eaten, ct);

        return new KcalResult((int)Math.Min(Math.Round(figures.Sum(f => f.Calories), 0), int.MaxValue),
            entries.Count(e => !e.IsSnack), eaten.Count(e => !e.IsSnack));
    }

    private sealed record KcalResult(int TotalKcal, int MealsPlanned, int MealsCompleted);
}
