namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Infrastructure.Persistence;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shared.Infrastructure.Messaging.Ef.Outbox;

/// <summary>Integration tests for <c>GoalMilestoneEvaluator</c> against a real PostgreSQL container.</summary>
public sealed class GoalMilestoneEvaluatorTests : IClassFixture<DatabaseFixture>
{
    private static readonly DateOnly Today = TestClock.Today;
    private static readonly DateOnly Yesterday = Today.AddDays(-1);

    private readonly DatabaseFixture _db;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="db">The shared database container fixture.</param>
    public GoalMilestoneEvaluatorTests(DatabaseFixture db) => _db = db;

    /// <summary>Losing: an entry reaching the profile's target alerts once, without any nutrition goal.</summary>
    [Fact]
    public async Task POST_WeightEntry_WhenLosingToTarget_WritesOneOutboxRow()
    {
        var (factory, client, userId) = await StartAsync(targetWeightKg: 70m);

        await LogAsync(client, Today.AddDays(-2), 72m);
        await LogAsync(client, Yesterday, 70m);
        await LogAsync(client, Today, 69m);

        (await CountAlertsAsync(factory, userId)).ShouldBe(1);
    }

    /// <summary>Gaining: nothing below the target, one alert when the entry reaches it.</summary>
    [Fact]
    public async Task POST_WeightEntry_WhenGainingToTarget_AlertsOnlyOnReach()
    {
        var (factory, client, userId) = await StartAsync(targetWeightKg: 70m);

        await LogAsync(client, Today.AddDays(-2), 64m);
        await LogAsync(client, Yesterday, 66m);
        (await CountAlertsAsync(factory, userId)).ShouldBe(0);

        await LogAsync(client, Today, 70.5m);

        (await CountAlertsAsync(factory, userId)).ShouldBe(1);
    }

    /// <summary>An entry that stays on the same side of the target sends nothing.</summary>
    [Fact]
    public async Task POST_WeightEntry_WhenTargetNotReached_WritesNoOutboxRow()
    {
        var (factory, client, userId) = await StartAsync(targetWeightKg: 65m);

        await LogAsync(client, Yesterday, 80m);
        await LogAsync(client, Today, 75m);

        (await CountAlertsAsync(factory, userId)).ShouldBe(0);
    }

    /// <summary>Correcting today's entry across the target alerts once, however often it is corrected.</summary>
    [Fact]
    public async Task POST_WeightEntry_WhenSameDayCorrectionCrossesTarget_AlertsOnce()
    {
        var (factory, client, userId) = await StartAsync(targetWeightKg: 70m);

        await LogAsync(client, Yesterday, 72m);
        await LogAsync(client, Today, 71m);
        (await CountAlertsAsync(factory, userId)).ShouldBe(0);

        await LogAsync(client, Today, 69.5m);
        await LogAsync(client, Today, 71m);
        await LogAsync(client, Today, 69m);

        (await CountAlertsAsync(factory, userId)).ShouldBe(1);
    }

    /// <summary>A new target set on the profile can be reached again; re-saving the same one cannot.</summary>
    [Fact]
    public async Task POST_WeightEntry_WhenTargetChanges_AlertsAgain()
    {
        var (factory, client, userId) = await StartAsync(targetWeightKg: 70m);
        await LogAsync(client, Today.AddDays(-4), 72m);
        await LogAsync(client, Today.AddDays(-3), 69m);

        await SaveProfileAsync(client, HttpMethod.Put, targetWeightKg: 70m, HttpStatusCode.NoContent);
        await LogAsync(client, Today.AddDays(-2), 71m);
        (await CountAlertsAsync(factory, userId)).ShouldBe(1);

        await SaveProfileAsync(client, HttpMethod.Put, targetWeightKg: 68m, HttpStatusCode.NoContent);
        await LogAsync(client, Yesterday, 67m);

        (await CountAlertsAsync(factory, userId)).ShouldBe(2);
    }

    /// <summary>With goal alerts switched off nothing is sent.</summary>
    [Fact]
    public async Task POST_WeightEntry_WhenGoalAlertsDisabled_WritesNoOutboxRow()
    {
        var (factory, client, userId) = await StartAsync(targetWeightKg: 70m);
        var settings = new DietReminderSettingsRequest(
            MealRemindersEnabled: true,
            MealReminderLeadTimeMinutes: 15,
            MealMissedGraceMinutes: 30,
            WaterRemindersEnabled: true,
            WaterReminderIntervalMinutes: 60,
            WaterWindowStart: new TimeOnly(6, 0),
            WaterWindowEnd: new TimeOnly(22, 0),
            WeeklySummaryEnabled: true,
            WeeklySummaryDayOfWeek: DayOfWeek.Sunday,
            WeeklySummaryTimeOfDay: new TimeOnly(8, 0),
            GoalAlertsEnabled: false);
        var saved = await client.PutAsJsonAsync("/api/v1/diet-reminder-settings", settings, TestContext.Current.CancellationToken);
        saved.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        await LogAsync(client, Yesterday, 72m);
        await LogAsync(client, Today, 69m);

        (await CountAlertsAsync(factory, userId)).ShouldBe(0);
    }

    private async Task<(DietPlannerWebApplicationFactory Factory, HttpClient Client, string UserId)> StartAsync(
        decimal targetWeightKg)
    {
        var userId = $"goal-milestone-{Guid.CreateVersion7():N}";
        var factory = new DietPlannerWebApplicationFactory(_db.ConnectionString, userId);
        var client = factory.CreateClient();
        await SaveProfileAsync(client, HttpMethod.Post, targetWeightKg, HttpStatusCode.Created);
        return (factory, client, userId);
    }

    private static async Task SaveProfileAsync(
        HttpClient client, HttpMethod method, decimal targetWeightKg, HttpStatusCode expected)
    {
        using var request = new HttpRequestMessage(method, "/api/v1/profile")
        {
            Content = JsonContent.Create(new ProfileRequest(
                new DateOnly(1990, 1, 1), "Male", 180m, 80m, targetWeightKg, "ModeratelyActive")),
        };
        var response = await client.SendAsync(request, TestContext.Current.CancellationToken);
        response.StatusCode.ShouldBe(expected);
    }

    private static async Task LogAsync(HttpClient client, DateOnly date, decimal weightKg)
    {
        var response = await client.PostAsJsonAsync(
            "/api/v1/weight-entries", new LogWeightEntryRequest(date, weightKg), TestContext.Current.CancellationToken);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    private static async Task<int> CountAlertsAsync(DietPlannerWebApplicationFactory factory, string userId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<DietPlannerDbContext>();

        // Postgres jsonb doesn't support LIKE — load matching event-type rows then filter
        // by payload substring in memory.
        var rows = await dbContext.Set<OutboxMessageEntity>()
            .Where(x => x.EventType.Contains("GoalMilestoneReachedIntegrationEvent"))
            .ToListAsync(TestContext.Current.CancellationToken);
        return rows.Count(x => x.Payload.Contains(userId, StringComparison.Ordinal));
    }
}
