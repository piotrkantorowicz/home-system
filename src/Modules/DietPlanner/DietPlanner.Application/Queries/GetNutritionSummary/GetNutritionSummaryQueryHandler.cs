namespace DietPlanner.Application.Queries.GetNutritionSummary;

using DietPlanner.Application.Nutrition;
using DietPlanner.Application.Persistence;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class GetNutritionSummaryQueryHandler(
    IDietPlannerReadDbContext dbContext,
    IMealNutritionService nutrition)
    : IQueryHandler<GetNutritionSummaryQuery, IReadOnlyList<DailyNutritionDto>>
{
    public async Task<IReadOnlyList<DailyNutritionDto>> HandleAsync(
        GetNutritionSummaryQuery query, CancellationToken ct = default)
    {
        var eaten = await dbContext.MealEntries
            .AsNoTracking()
            .Where(me => me.PersonId == query.PersonId
                && (me.Status == MealEntryStatus.Done || me.Status == MealEntryStatus.Modified)
                && (query.From == null || me.Date >= query.From)
                && (query.To == null || me.Date <= query.To))
            .Select(MealNutritionSource.FromEntry)
            .ToListAsync(ct);

        var figures = await nutrition.GetAsync(eaten, ct);

        return eaten
            .Zip(figures, (meal, total) => (meal.Date, Total: total))
            .GroupBy(x => x.Date)
            .Select(g =>
            {
                var total = g.Aggregate(NutritionInfo.Zero, (sum, x) => sum.Add(x.Total));

                return new DailyNutritionDto(g.Key,
                    Math.Round(total.Calories, 1),
                    Math.Round(total.Protein, 1),
                    Math.Round(total.Carbs, 1),
                    Math.Round(total.Fat, 1),
                    Math.Round(total.Fiber, 1));
            })
            .OrderBy(x => x.Date)
            .ToList();
    }
}
