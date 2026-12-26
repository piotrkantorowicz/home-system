namespace DietPlanner.Infrastructure.Persistence;

using DietPlanner.Application.Nutrition;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Logging;

/// <summary>
/// Gives eaten meals that have no kept figures today's figures. Runs in code right after the migrations, not as SQL
/// in one: units, densities and decimal rounding then match what the app shows exactly. Safe to repeat, and the
/// run is safe while the previous app version serves; a later run also picks up meals that version marked as eaten,
/// but not filled meals that it changed afterwards. A meal whose figures cannot be calculated is skipped.
/// </summary>
internal sealed partial class EatenNutritionBackfill(
    DietPlannerDbContext dbContext,
    IMealNutritionService nutrition,
    ILogger<EatenNutritionBackfill> logger)
{
    /// <summary>Meals locked and saved in one transaction.</summary>
    internal int BatchSize { get; init; } = 500;

    /// <summary>Fills every eaten meal without figures, in batches.</summary>
    /// <param name="ct">Cancellation; the batches already saved stay.</param>
    public async Task RunAsync(CancellationToken ct)
    {
        IExecutionStrategy strategy = dbContext.Database.CreateExecutionStrategy();
        Guid? last = Guid.Empty;
        while (last is { } after)
            last = await strategy.ExecuteAsync(after, FillBatchAsync, ct);
    }

    // Returns the last id of the batch, or null at the end. Going on from there is what gets past skipped meals.
    private async Task<Guid?> FillBatchAsync(Guid after, CancellationToken ct)
    {
        dbContext.ChangeTracker.Clear();
        await using IDbContextTransaction transaction = await dbContext.Database.BeginTransactionAsync(ct);

        // Lock first, read after: a meal deleted or edited meanwhile is then skipped or read as it is now.
        List<Guid> locked = await dbContext.Database.SqlQuery<Guid>($"""
            SELECT id AS "Value" FROM meal_entries
            WHERE status <> 'Planned' AND eaten_calories IS NULL AND id > {after}
            ORDER BY id LIMIT {BatchSize} FOR UPDATE
            """).ToListAsync(ct);
        if (locked.Count == 0) return null;

        List<MealEntryId> ids = locked.ConvertAll(MealEntryId.From);
        List<MealEntry> entries = await dbContext.MealEntries
            .Include(e => e.ActualProducts)
            .Where(e => ids.Contains(e.Id))
            .ToListAsync(ct);

        await KeepFiguresAsync(entries, ct);
        await dbContext.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return locked[^1];
    }

    private async Task KeepFiguresAsync(List<MealEntry> entries, CancellationToken ct)
    {
        try
        {
            await nutrition.KeepEatenFiguresAsync(entries, ct);
        }
        catch (OverflowException) when (entries.Count > 1)
        {
            foreach (MealEntry entry in entries)
                await KeepFiguresAsync([entry], ct);
        }
        catch (OverflowException)
        {
            LogSkipped(logger, entries[0].Id.Value);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Meal {MealEntryId} keeps no figures: they are out of range.")]
    private static partial void LogSkipped(ILogger logger, Guid mealEntryId);
}
