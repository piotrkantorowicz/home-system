namespace DietPlanner.Application.Queries.GetWeeklySummary;

using DietPlanner.Application.Nutrition;
using DietPlanner.Application.Persistence;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class GetWeeklySummaryQueryHandler
    : IQueryHandler<GetWeeklySummaryQuery, WeeklySummaryDto>
{
    private const decimal MlPerLiter = 1000m;

    private readonly IDietPlannerReadDbContext _db;
    private readonly IMealNutritionService _nutrition;

    public GetWeeklySummaryQueryHandler(IDietPlannerReadDbContext db, IMealNutritionService nutrition)
    {
        _db = db;
        _nutrition = nutrition;
    }

    public async Task<WeeklySummaryDto> HandleAsync(
        GetWeeklySummaryQuery query, CancellationToken ct = default)
    {
        int days = query.WeekEnd.DayNumber - query.WeekStart.DayNumber + 1;
        int targetKcal = await ComputeTargetKcalAsync(query.PersonId, days, ct);
        KcalResult kcalResult = await ComputeTotalKcalAndCountsAsync(query, ct);
        decimal avgWaterLiters = await ComputeAvgWaterLitersAsync(query, days, ct);
        decimal? weightDeltaKg = await ComputeWeightDeltaAsync(query, ct);

        return new WeeklySummaryDto(
            WeekStart: query.WeekStart,
            WeekEnd: query.WeekEnd,
            TotalKcal: kcalResult.TotalKcal,
            TargetKcal: targetKcal,
            AvgWaterLiters: avgWaterLiters,
            WeightDeltaKg: weightDeltaKg,
            MealsCompleted: kcalResult.MealsCompleted,
            MealsPlanned: kcalResult.MealsPlanned);
    }

    private async Task<int> ComputeTargetKcalAsync(Guid personId, int days, CancellationToken ct)
    {
        var goal = await _db.UserGoals
            .AsNoTracking()
            .Where(g => g.PersonId == personId)
            .Select(g => g.DailyCalorieTarget)
            .FirstOrDefaultAsync(ct);

        return (int)Math.Min((long)(goal ?? 0) * days, int.MaxValue);
    }

    private async Task<decimal> ComputeAvgWaterLitersAsync(
        GetWeeklySummaryQuery query, int days, CancellationToken ct)
    {
        int totalMl = await _db.WaterIntakes
            .AsNoTracking()
            .Where(w => w.PersonId == query.PersonId
                && w.Date >= query.WeekStart
                && w.Date <= query.WeekEnd)
            .SumAsync(w => w.AmountMl, ct);

        return Math.Round(totalMl / MlPerLiter / days, 2);
    }

    private async Task<decimal?> ComputeWeightDeltaAsync(
        GetWeeklySummaryQuery query, CancellationToken ct)
    {
        var weights = await _db.WeightEntries
            .AsNoTracking()
            .Where(w => w.PersonId == query.PersonId
                && w.Date >= query.WeekStart
                && w.Date <= query.WeekEnd)
            .OrderBy(w => w.Date)
            .Select(w => w.WeightKg)
            .ToListAsync(ct);

        if (weights.Count < 2) return null;

        return Math.Round(weights[weights.Count - 1] - weights[0], 2);
    }

    private async Task<KcalResult> ComputeTotalKcalAndCountsAsync(
        GetWeeklySummaryQuery query, CancellationToken ct)
    {
        var entries = await _db.MealEntries
            .AsNoTracking()
            .Where(me => me.PersonId == query.PersonId
                && me.Date >= query.WeekStart
                && me.Date <= query.WeekEnd)
            .Select(MealNutritionSource.FromEntry)
            .ToListAsync(ct);

        List<MealNutritionSource> eaten = entries.Where(e => e.IsEaten).ToList();
        var figures = await _nutrition.GetAsync(eaten, ct);

        return new KcalResult((int)Math.Min(Math.Round(figures.Sum(f => f.Calories), 0), int.MaxValue),
            entries.Count(e => !e.IsSnack), eaten.Count(e => !e.IsSnack));
    }

    private sealed record KcalResult(int TotalKcal, int MealsPlanned, int MealsCompleted);
}
