namespace DietPlanner.Infrastructure.Persistence.Repositories;

using DietPlanner.Domain.Ledgers;
using DietPlanner.Domain.Repositories;
using Microsoft.EntityFrameworkCore;

internal sealed class PlannedMealNoticeRepository(DietPlannerDbContext dbContext) : IPlannedMealNoticeRepository
{
    public async Task AddAsync(PlannedMealNotice notice, CancellationToken ct = default)
        => await dbContext.PlannedMealNotices.AddAsync(notice, ct);

    public async Task<IReadOnlyList<(PlannedMealNotice Notice, DateOnly MealDate)>> GetSettledAsync(
        DateTime quietSinceUtc, CancellationToken ct = default)
    {
        var settled = await dbContext.PlannedMealNotices
            .Where(notice => !dbContext.PlannedMealNotices.Any(later =>
                later.PersonId == notice.PersonId
                && later.PlannedByPersonId == notice.PlannedByPersonId
                && later.CreatedAt > quietSinceUtc))
            .Join(dbContext.MealEntries, notice => notice.MealEntryId, meal => meal.Id, (notice, meal) => new { notice, meal.Date })
            .ToListAsync(ct);

        return [.. settled.Select(x => (x.notice, x.Date))];
    }

    public void Remove(PlannedMealNotice notice)
        => dbContext.PlannedMealNotices.Remove(notice);
}
