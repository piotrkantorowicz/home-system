namespace DietPlanner.IntegrationTests.Workers;

using DietPlanner.Application.Workers;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;
using DietPlanner.Infrastructure.Persistence;
using DietPlanner.Infrastructure.Workers;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

/// <summary>Integration tests for <c>MealReminderCandidateQueries</c> against a real PostgreSQL container.</summary>
public sealed class MealReminderCandidateQueriesTests(DatabaseFixture db) : IClassFixture<DatabaseFixture>
{
    private static readonly TimeOnly Noon = new(12, 0);

    /// <summary>A meal that is due carries the time it was planned for in Warsaw, in winter and in summer.</summary>
    /// <param name="month">Month of the meal.</param>
    /// <param name="offsetHours">Hours that Warsaw is ahead of UTC then.</param>
    [Theory]
    [InlineData(1, 1)]
    [InlineData(7, 2)]
    public async Task GetDueReminders_PlannedForNoonInWarsaw_KeepsTheLocalTime(int month, int offsetHours)
    {
        var date = new DateOnly(2026, month, 15);
        DateTimeOffset planned = new(date, Noon, TimeSpan.FromHours(offsetHours));

        MealReminderCandidate candidate = await SingleCandidateAsync(date,
            (sut, ct) => sut.GetDueRemindersAsync(planned.UtcDateTime.AddMinutes(-10), ct));

        // EqualsExact: the same moment in UTC would be equal, but reads as another time.
        candidate.PlannedAt.EqualsExact(planned).ShouldBeTrue($"was {candidate.PlannedAt:O}");
    }

    /// <summary>A meal that was missed carries the time it was planned for in Warsaw, in winter and in summer.</summary>
    /// <param name="month">Month of the meal.</param>
    /// <param name="offsetHours">Hours that Warsaw is ahead of UTC then.</param>
    [Theory]
    [InlineData(1, 1)]
    [InlineData(7, 2)]
    public async Task GetMissedReminders_PlannedForNoonInWarsaw_KeepsTheLocalTime(int month, int offsetHours)
    {
        var date = new DateOnly(2026, month, 15);
        DateTimeOffset planned = new(date, Noon, TimeSpan.FromHours(offsetHours));

        MealReminderCandidate candidate = await SingleCandidateAsync(date,
            (sut, ct) => sut.GetMissedRemindersAsync(planned.UtcDateTime.AddHours(2), ct));

        candidate.PlannedAt.EqualsExact(planned).ShouldBeTrue($"was {candidate.PlannedAt:O}");
    }

    private async Task<MealReminderCandidate> SingleCandidateAsync(
        DateOnly date,
        Func<MealReminderCandidateQueries, CancellationToken, Task<IReadOnlyList<MealReminderCandidate>>> query)
    {
        var ct = TestContext.Current.CancellationToken;
        var personId = Guid.CreateVersion7();
        await using var context = new DietPlannerDbContext(
            new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(db.ConnectionString).Options);

        var schedule = MealScheduleConfig.Create(MealScheduleConfigId.New(), personId, [("Lunch", Noon)], TestClock.UtcNow);
        var recipe = Recipe.Create(RecipeId.New(), "Soup", description: null, instructions: null, servings: 1,
            prepTimeMinutes: null, createdByUserId: $"reminder-{personId:N}", TestClock.UtcNow);
        context.MealScheduleConfigs.Add(schedule);
        context.Recipes.Add(recipe);
        context.DietReminderSettings.Add(DietReminderSettings.Create(
            DietReminderSettingsId.New(), personId, TestClock.UtcNow, mealRemindersEnabled: true, mealReminderLeadTimeMinutes: 15));
        await context.SaveChangesAsync(ct);
        context.MealEntries.Add(MealEntry.Create(MealEntryId.New(), personId, date, schedule.Slots.First().Id, recipe.Id,
            servings: 1m, notes: null, mealTime: Noon, sequenceOrder: 1, TestClock.UtcNow));
        await context.SaveChangesAsync(ct);

        var sut = new MealReminderCandidateQueries(
            context, Options.Create(new DietReminderTickServiceOptions { TimeZoneId = "Europe/Warsaw" }));
        return (await query(sut, ct)).Single(c => c.PersonId == personId);
    }
}
