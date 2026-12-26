namespace DietPlanner.IntegrationTests.Workers;

using DietPlanner.Application.Workers;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;
using DietPlanner.Infrastructure.Persistence;
using DietPlanner.Infrastructure.Workers;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

/// <summary>Integration tests for <c>WaterReminderCandidateQueries</c> against a real PostgreSQL container.</summary>
public sealed class WaterReminderCandidateQueriesTests(DatabaseFixture db) : IClassFixture<DatabaseFixture>
{
    // 23:30 UTC on 29 April is 01:30 on 30 April in Warsaw.
    private static readonly DateTime Now = new(2026, 4, 29, 23, 30, 0, DateTimeKind.Utc);
    private static readonly DateOnly WarsawToday = new(2026, 4, 30);

    /// <summary>Tracking switched off: no candidate, although reminders are on.</summary>
    [Fact]
    public async Task GetCandidates_WhenTrackingIsOff_LeavesThePersonOut()
        => (await IsCandidateAsync(targetMl: 2000, tracking: false)).ShouldBeFalse();

    /// <summary>Several drinks of the local day add up to the target: no candidate.</summary>
    [Fact]
    public async Task GetCandidates_WhenTodaysDrinksReachTheTarget_LeavesThePersonOut()
        => (await IsCandidateAsync(targetMl: 2000, tracking: true, (WarsawToday, 1500), (WarsawToday, 500))).ShouldBeFalse();

    /// <summary>Below the target: still a candidate.</summary>
    [Fact]
    public async Task GetCandidates_WhenBelowTheTarget_KeepsThePerson()
        => (await IsCandidateAsync(targetMl: 2000, tracking: true, (WarsawToday, 1999))).ShouldBeTrue();

    /// <summary>The target was reached on the UTC date, which is already yesterday in Warsaw: a candidate again.</summary>
    [Fact]
    public async Task GetCandidates_WhenTheTargetWasReachedYesterdayLocally_KeepsThePerson()
        => (await IsCandidateAsync(targetMl: 2000, tracking: true, (WarsawToday.AddDays(-1), 2500))).ShouldBeTrue();

    /// <summary>No saved water settings: tracking counts as on, with the default target.</summary>
    /// <param name="drunkMl">Amount drunk today.</param>
    /// <param name="expected">Whether the person is a candidate.</param>
    [Theory]
    [InlineData(0, true)]
    [InlineData(HydrationConfig.DefaultDailyWaterTargetMl - 1, true)]
    [InlineData(HydrationConfig.DefaultDailyWaterTargetMl, false)]
    public async Task GetCandidates_WithoutWaterSettings_UsesTheDefaultTarget(int drunkMl, bool expected)
        => (await (drunkMl == 0
            ? IsCandidateAsync(targetMl: null)
            : IsCandidateAsync(targetMl: null, tracking: true, (WarsawToday, drunkMl)))).ShouldBe(expected);

    private async Task<bool> IsCandidateAsync(
        int? targetMl, bool tracking = true, params (DateOnly Date, int AmountMl)[] drinks)
    {
        var ct = TestContext.Current.CancellationToken;
        var personId = Guid.CreateVersion7();
        await using var context = new DietPlannerDbContext(
            new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(db.ConnectionString).Options);

        context.DietReminderSettings.Add(DietReminderSettings.Create(DietReminderSettingsId.New(), personId, Now));
        if (targetMl is { } target)
            context.HydrationConfigs.Add(HydrationConfig.Create(
                HydrationConfigId.New(), personId, Now, target, trackWaterIntake: tracking));
        context.WaterIntakes.AddRange(drinks.Select(d =>
            WaterIntake.Create(WaterIntakeId.New(), personId, d.Date, d.AmountMl, note: null, Now)));
        await context.SaveChangesAsync(ct);

        var sut = new WaterReminderCandidateQueries(
            context, Options.Create(new DietReminderTickServiceOptions { TimeZoneId = "Europe/Warsaw" }));
        return (await sut.GetCandidatesAsync(Now, ct)).Any(c => c.PersonId == personId);
    }
}
