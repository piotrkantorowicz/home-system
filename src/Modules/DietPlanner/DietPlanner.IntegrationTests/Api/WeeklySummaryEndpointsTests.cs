namespace DietPlanner.IntegrationTests.Api;

using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetWeeklySummary;
using DietPlanner.Application.Workers;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.Extensions.DependencyInjection;

/// <summary>
/// The weekly figures behind <c>GET /api/v1/weekly-summary</c> and behind the weekly notification
/// (<see cref="IWeeklySummaryCandidateQueries.GetStatsAsync"/>), both against PostgreSQL (Testcontainers).
/// </summary>
public sealed class WeeklySummaryEndpointsTests(DatabaseFixture db) : IClassFixture<DatabaseFixture>
{
    private static readonly DateOnly WeekStart = TestClock.Today.AddDays(-5);
    private static readonly DateOnly WeekEnd = TestClock.Today.AddDays(1);

    /// <summary><c>GET</c> weekly summary takes its calories from eaten (Done or Modified) meals only.</summary>
    [Fact]
    public async Task GET_WeeklySummary_WithMixedWeek_CountsCaloriesOfEatenMealsOnly()
    {
        var client = db.ClientFor($"weekly-mixed-{Guid.NewGuid():N}");
        await SeedMixedWeekAsync(client);

        var summary = await GetSummaryAsync(client);

        summary.TotalKcal.ShouldBe(680);
        summary.MealsPlanned.ShouldBe(4);
        summary.MealsCompleted.ShouldBe(3);
    }

    /// <summary>A week with nothing eaten reports no calories and keeps the planned count.</summary>
    [Fact]
    public async Task GET_WeeklySummary_WhenOnlyPlannedMeals_ReturnsZeroKcal()
    {
        var client = db.ClientFor($"weekly-planned-{Guid.NewGuid():N}");
        await SeedPlannedWeekAsync(client);

        var summary = await GetSummaryAsync(client);

        summary.TotalKcal.ShouldBe(0);
        summary.MealsPlanned.ShouldBe(2);
        summary.MealsCompleted.ShouldBe(0);
    }

    /// <summary>The notification figures take their calories from eaten (Done or Modified) meals only.</summary>
    [Fact]
    public async Task GetStats_WithMixedWeek_CountsCaloriesOfEatenMealsOnly()
    {
        var subject = $"weekly-stats-mixed-{Guid.NewGuid():N}";
        await SeedMixedWeekAsync(db.ClientFor(subject));

        var stats = await GetStatsAsync(subject);

        stats.TotalKcal.ShouldBe(680);
        stats.MealsPlanned.ShouldBe(4);
        stats.MealsCompleted.ShouldBe(3);
    }

    /// <summary>The notification figures for a week with nothing eaten have no calories.</summary>
    [Fact]
    public async Task GetStats_WhenOnlyPlannedMeals_ReturnsZeroKcal()
    {
        var subject = $"weekly-stats-planned-{Guid.NewGuid():N}";
        await SeedPlannedWeekAsync(db.ClientFor(subject));

        var stats = await GetStatsAsync(subject);

        stats.TotalKcal.ShouldBe(0);
        stats.MealsPlanned.ShouldBe(2);
        stats.MealsCompleted.ShouldBe(0);
    }

    /// <summary>The target and the average water cover every day of the period, first and last included.</summary>
    [Theory]
    [InlineData(7, 14000, 1.00)]
    [InlineData(14, 28000, 0.50)]
    public async Task GET_WeeklySummary_ForPeriodOfGivenLength_UsesItsNumberOfDays(
        int days, int expectedTargetKcal, double expectedAvgWaterLiters)
    {
        var client = db.ClientFor($"weekly-period-{Guid.NewGuid():N}");
        var from = TestClock.Today.AddDays(1 - days);
        await SeedGoalAndWaterAsync(client, from, TestClock.Today);

        var summary = await GetSummaryAsync(client, from, TestClock.Today);

        summary.TargetKcal.ShouldBe(expectedTargetKcal);
        summary.AvgWaterLiters.ShouldBe((decimal)expectedAvgWaterLiters);
    }

    /// <summary>A period too long for its target to fit reports the largest value instead of a wrapped one.</summary>
    [Fact]
    public async Task GET_WeeklySummary_WhenTargetExceedsInt32_ReturnsMaxValue()
    {
        var client = db.ClientFor($"weekly-long-{Guid.NewGuid():N}");
        await SeedGoalAndWaterAsync(client, WeekStart, WeekEnd);

        var summary = await GetSummaryAsync(client, DateOnly.MinValue, DateOnly.MaxValue);

        summary.TargetKcal.ShouldBe(int.MaxValue);
    }

    /// <summary>The notification figures for a week: seven daily targets and a seventh of the water.</summary>
    [Fact]
    public async Task GetStats_ForSevenDays_UsesSevenDays()
    {
        var subject = $"weekly-stats-period-{Guid.NewGuid():N}";
        await SeedGoalAndWaterAsync(db.ClientFor(subject), WeekStart, WeekEnd);

        var stats = await GetStatsAsync(subject);

        stats.TargetKcal.ShouldBe(14000);
        stats.AvgWaterLiters.ShouldBe(1.00m);
    }

    /// <summary>The notification figures cap a target too large to fit, as the on-demand summary does.</summary>
    [Fact]
    public async Task GetStats_WhenTargetExceedsInt32_ReturnsMaxValue()
    {
        var subject = $"weekly-stats-long-{Guid.NewGuid():N}";
        await SeedGoalAndWaterAsync(db.ClientFor(subject), WeekStart, WeekEnd, dailyTargetKcal: 400_000_000);

        var stats = await GetStatsAsync(subject);

        stats.TargetKcal.ShouldBe(int.MaxValue);
    }

    // One meal stays planned (320 kcal), one is done (80 kcal), two are eaten differently: two servings of a
    // 150 kcal recipe plus 50 g of a 200 kcal/100 g product (400 kcal), and 100 g of that product alone (200 kcal).
    private static async Task SeedMixedWeekAsync(HttpClient client)
    {
        var ct = TestContext.Current.CancellationToken;
        var slotId = await CreateSlotAsync(client);
        var planned = await CreateRecipeAsync(client, grams: 80m);
        var eatenInstead = await CreateRecipeAsync(client, grams: 150m);
        var extra = await CreateProductAsync(client, caloriesPer100g: 200m);

        await CreateMealAsync(client, slotId, planned, servings: 4m, WeekStart);
        var done = await CreateMealAsync(client, slotId, planned, servings: 1m, WeekStart.AddDays(1));
        var modified = await CreateMealAsync(client, slotId, planned, servings: 2m, WeekStart.AddDays(2));
        var productsOnly = await CreateMealAsync(client, slotId, planned, servings: 3m, WeekStart.AddDays(3));

        (await client.PatchAsync($"/api/v1/meals/{done}/complete", null, ct)).EnsureSuccessStatusCode();
        (await client.PatchAsJsonAsync(
            $"/api/v1/meals/{modified}/override",
            new OverrideMealEntryRequest(eatenInstead, [new ActualProductRequest(extra, 50m, "g")]),
            ct)).EnsureSuccessStatusCode();
        (await client.PatchAsJsonAsync(
            $"/api/v1/meals/{productsOnly}/override",
            new OverrideMealEntryRequest(ActualRecipeId: null, [new ActualProductRequest(extra, 100m, "g")]),
            ct)).EnsureSuccessStatusCode();
    }

    private static async Task SeedPlannedWeekAsync(HttpClient client)
    {
        var slotId = await CreateSlotAsync(client);
        var recipe = await CreateRecipeAsync(client, grams: 80m);

        await CreateMealAsync(client, slotId, recipe, servings: 1m, WeekStart);
        await CreateMealAsync(client, slotId, recipe, servings: 2m, WeekStart.AddDays(1));
    }

    // A daily target and 3.5 litres of water on each end of the period.
    private static async Task SeedGoalAndWaterAsync(
        HttpClient client, DateOnly from, DateOnly to, int dailyTargetKcal = 2000)
    {
        var ct = TestContext.Current.CancellationToken;
        (await client.PostAsJsonAsync("/api/v1/goals", new GoalRequest(dailyTargetKcal, null, null, null, null), ct))
            .EnsureSuccessStatusCode();

        foreach (var date in new[] { from, to })
        {
            (await client.PostAsJsonAsync("/api/v1/hydration/intake", new LogWaterIntakeRequest(date, 3500, null), ct))
                .EnsureSuccessStatusCode();
        }
    }

    private static Task<WeeklySummaryDto> GetSummaryAsync(HttpClient client)
        => GetSummaryAsync(client, WeekStart, WeekEnd);

    private static async Task<WeeklySummaryDto> GetSummaryAsync(HttpClient client, DateOnly from, DateOnly to)
    {
        var summary = await client.GetFromJsonAsync<WeeklySummaryDto>(
            $"/api/v1/weekly-summary?weekStart={from:yyyy-MM-dd}&weekEnd={to:yyyy-MM-dd}",
            TestContext.Current.CancellationToken);
        return summary.ShouldNotBeNull();
    }

    private async Task<WeeklyStats> GetStatsAsync(string subject)
    {
        // TestHostTracker disposes the host when the test ends.
        var host = new DietPlannerWebApplicationFactory(db.ConnectionString);
        await using var scope = host.Services.CreateAsyncScope();
        var queries = scope.ServiceProvider.GetRequiredService<IWeeklySummaryCandidateQueries>();

        return await queries.GetStatsAsync(
            TestAuthHandler.PersonIdFor(subject), WeekStart, WeekEnd, TestContext.Current.CancellationToken);
    }

    private static async Task<Guid> CreateSlotAsync(HttpClient client)
    {
        var ct = TestContext.Current.CancellationToken;
        (await client.PutAsJsonAsync(
            "/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Breakfast", "07:00")]),
            ct)).EnsureSuccessStatusCode();

        var schedule = await client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", ct);
        return schedule.ShouldNotBeNull().Slots[0].Id;
    }

    private static async Task<Guid> CreateProductAsync(HttpClient client, decimal caloriesPer100g)
    {
        var response = await client.PostAsJsonAsync(
            "/api/v1/products",
            new CreateProductRequest($"Product {Guid.NewGuid():N}", caloriesPer100g, 5m, 10m, 2m, 1m, "g", null, null),
            TestContext.Current.CancellationToken);
        return await ReadIdAsync(response);
    }

    private static async Task<Guid> CreateRecipeAsync(HttpClient client, decimal grams)
    {
        var productId = await CreateProductAsync(client, caloriesPer100g: 100m);
        var response = await client.PostAsJsonAsync(
            "/api/v1/recipes",
            new CreateRecipeRequest(
                Name: $"Recipe {Guid.NewGuid():N}",
                Description: null,
                Instructions: null,
                Servings: 1,
                PrepTimeMinutes: 5,
                Ingredients: [new RecipeIngredientRequest(productId, grams, "g")]),
            TestContext.Current.CancellationToken);
        return await ReadIdAsync(response);
    }

    private static async Task<Guid> CreateMealAsync(
        HttpClient client, Guid slotId, Guid recipeId, decimal servings, DateOnly date)
    {
        var response = await client.PostAsJsonAsync(
            "/api/v1/meals",
            new CreateMealEntryRequest(
                Date: date,
                MealSlotId: slotId,
                RecipeId: recipeId,
                Servings: servings,
                Notes: null,
                MealTime: null,
                SequenceOrder: 0),
            TestContext.Current.CancellationToken);
        return await ReadIdAsync(response);
    }

    private static async Task<Guid> ReadIdAsync(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        return Guid.Parse(body.Trim('"'));
    }
}
