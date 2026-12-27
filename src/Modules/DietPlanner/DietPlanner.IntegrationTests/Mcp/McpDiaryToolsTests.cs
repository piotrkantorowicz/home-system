namespace DietPlanner.IntegrationTests.Mcp;

using System.Net.Http.Json;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetNutritionSummary;
using DietPlanner.IntegrationTests.Infrastructure;
using DietPlanner.Mcp;

/// <summary>Integration tests for the diary MCP tools: the caller's month matches REST, ranges are bounded and other people's diaries stay out.</summary>
public sealed class McpDiaryToolsTests(DatabaseFixture db) : IClassFixture<DatabaseFixture>
{
    private readonly McpTestHost _mcp = db.Mcp;
    private readonly string _tag = Guid.CreateVersion7().ToString("N")[^8..];

    /// <summary>A full calendar month of planned and completed meals reads the same over MCP as over REST.</summary>
    [Fact]
    public async Task GetMealEntries_FullMonth_MatchesRest()
    {
        var me = $"diary-me-{_tag}";
        var rest = _mcp.Rest(me);
        await PlanMonthAsync(rest, $"Porridge {_tag}");
        var restMeals = await rest.GetFromJsonAsync<IReadOnlyList<MealEntryDto>>(
            "/api/v1/meals?from=2026-10-01&to=2026-10-31", TestContext.Current.CancellationToken);
        (await rest.PatchAsync($"/api/v1/meals/{restMeals![0].Id}/complete", null, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        var products = await rest.GetFromJsonAsync<JsonElement>($"/api/v1/products?Search=Porridge {_tag} base", TestContext.Current.CancellationToken);
        var productId = products.GetProperty("items")[0].GetProperty("id").GetGuid();
        (await rest.PatchAsJsonAsync($"/api/v1/meals/{restMeals[1].Id}/override",
            new OverrideMealEntryRequest(null, [new ActualProductRequest(productId, 50m, "g")]), TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();

        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);
        var meals = await McpTestHost.CallAsync<IReadOnlyList<DiaryMealDto>>(client, "get_meal_entries", Range("2026-10-01", "2026-10-31"));

        meals.Count.ShouldBe(31);
        meals.Select(m => m.Id).ShouldBe(restMeals.OrderBy(m => m.Date).Select(m => m.Id));
        meals[0].Status.ShouldBe("Done");
        meals[1].ShouldSatisfyAllConditions(
            m => m.Status.ShouldBe("Modified"),
            m => m.ActualProducts.Select(p => (p.ProductName, p.Amount, p.Unit)).ShouldBe([($"Porridge {_tag} base", 50m, "g")]));
        meals.Skip(2).ShouldAllBe(m => m.Status == "Planned" && m.ActualProducts.Count == 0);
    }

    /// <summary>A recipe that its author made private after the caller planned it is not named in the caller's diary.</summary>
    [Fact]
    public async Task GetMealEntries_RecipeOfAnotherPersonGonePrivate_HidesItsName()
    {
        var ct = TestContext.Current.CancellationToken;
        var author = _mcp.Rest($"diary-author-{_tag}");
        var me = $"diary-guest-{_tag}";
        var rest = _mcp.Rest(me);
        var product = await author.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"Secret base {_tag}", 100m, 5m, 10m, 2m, 1m, "g", null, null), ct);
        var ingredients = new[] { new RecipeIngredientRequest(await product.Content.ReadFromJsonAsync<Guid>(ct), 100m, "g") };
        var created = await author.PostAsJsonAsync("/api/v1/recipes",
            new CreateRecipeRequest($"Secret stew {_tag}", null, null, 1, 5, ingredients, "Public"), ct);
        var recipeId = await created.Content.ReadFromJsonAsync<Guid>(ct);
        (await rest.PutAsJsonAsync("/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Lunch", "12:00")]), ct)).EnsureSuccessStatusCode();
        var schedule = await rest.GetFromJsonAsync<JsonElement>("/api/v1/meal-schedule", ct);
        var planned = await rest.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(new DateOnly(2026, 10, 1),
            schedule.GetProperty("slots")[0].GetProperty("id").GetGuid(), recipeId, 1m, null, null, 0), ct);
        (await rest.PatchAsJsonAsync($"/api/v1/meals/{await planned.Content.ReadFromJsonAsync<Guid>(ct)}/override",
            new OverrideMealEntryRequest(recipeId, []), ct)).EnsureSuccessStatusCode();
        (await author.PutAsJsonAsync($"/api/v1/recipes/{recipeId}",
            new UpdateRecipeRequest($"Secret stew {_tag}", null, null, 1, 5, ingredients, "Private"), ct)).EnsureSuccessStatusCode();

        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);
        var meals = await McpTestHost.CallAsync<IReadOnlyList<DiaryMealDto>>(client, "get_meal_entries", Range("2026-10-01", "2026-10-01"));

        var meal = meals.ShouldHaveSingleItem();
        meal.RecipeName.ShouldBe("Private recipe");
        meal.ActualRecipeId.ShouldBe(recipeId);
        meal.ActualRecipeName.ShouldBe("Private recipe");
        meal.Calories.ShouldBeGreaterThan(0);
    }

    /// <summary>A product that its author made private after the caller ate it is not named in the caller's diary.</summary>
    [Fact]
    public async Task GetMealEntries_ProductOfAnotherPersonGonePrivate_HidesItsName()
    {
        var ct = TestContext.Current.CancellationToken;
        var author = _mcp.Rest($"diary-maker-{_tag}");
        var me = $"diary-eater-{_tag}";
        var rest = _mcp.Rest(me);
        await PlanMonthAsync(rest, $"Soup {_tag}");
        var meal = (await rest.GetFromJsonAsync<IReadOnlyList<MealEntryDto>>(
            "/api/v1/meals?from=2026-10-01&to=2026-10-01", ct))!.Single();
        var created = await author.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"Secret bar {_tag}", 100m, 5m, 10m, 2m, 1m, "g", null, null, "Public"), ct);
        var productId = await created.Content.ReadFromJsonAsync<Guid>(ct);
        (await rest.PatchAsJsonAsync($"/api/v1/meals/{meal.Id}/override",
            new OverrideMealEntryRequest(null, [new ActualProductRequest(productId, 50m, "g")]), ct)).EnsureSuccessStatusCode();
        (await author.PutAsJsonAsync($"/api/v1/products/{productId}",
            new UpdateProductRequest($"Secret bar {_tag}", 100m, 5m, 10m, 2m, 1m, "g", null, null, "Private"), ct)).EnsureSuccessStatusCode();

        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);
        var meals = await McpTestHost.CallAsync<IReadOnlyList<DiaryMealDto>>(client, "get_meal_entries", Range("2026-10-01", "2026-10-01"));

        var eaten = meals.ShouldHaveSingleItem();
        eaten.ActualProducts.ShouldBe([new EatenProductDto(productId, "Private product", 50m, "g")]);
        eaten.Calories.ShouldBe(50m);
    }

    /// <summary>Daily totals over MCP equal the REST nutrition summary.</summary>
    [Fact]
    public async Task GetNutritionSummary_MatchesRest()
    {
        var me = $"diary-sum-{_tag}";
        var rest = _mcp.Rest(me);
        await PlanMonthAsync(rest, $"Stew {_tag}");
        // The 31st stays planned, so its meal must not count.
        for (var day = 1; day <= 30; day++)
        {
            (await rest.PostAsJsonAsync(
                "/api/v1/meals/bulk-complete",
                new BulkCompleteMealsRequest(new DateOnly(2026, 10, day)),
                TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        }

        var expected = await rest.GetFromJsonAsync<IReadOnlyList<DailyNutritionDto>>(
            "/api/v1/meals/nutrition-summary?from=2026-10-01&to=2026-10-31", TestContext.Current.CancellationToken);

        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);
        var summary = await McpTestHost.CallAsync<IReadOnlyList<DailyNutritionDto>>(client, "get_nutrition_summary", Range("2026-10-01", "2026-10-31"));

        summary.ShouldBe(expected);
        summary.Count.ShouldBe(30);
    }

    /// <summary>Ranges longer than 31 days or reversed are rejected.</summary>
    [Theory]
    [InlineData("get_meal_entries", "2026-10-01", "2026-11-01", "at most 31")]
    [InlineData("get_nutrition_summary", "2026-10-01", "2026-11-01", "at most 31")]
    [InlineData("get_meal_entries", "2026-10-02", "2026-10-01", "before from")]
    public async Task DiaryTools_WithInvalidRange_Fail(string tool, string from, string to, string message)
    {
        await using var client = await _mcp.ConnectAsync($"diary-range-{_tag}", DietPlannerMcp.ReadScope);

        var error = await McpTestHost.CallExpectingErrorAsync(client, tool, Range(from, to));

        error.ShouldContain(message);
    }

    /// <summary>Another person's diary on the same dates is not visible.</summary>
    [Fact]
    public async Task GetMealEntries_DoesNotShowOtherPeoplesMeals()
    {
        await PlanMonthAsync(_mcp.Rest($"diary-other-{_tag}"), $"Other {_tag}");

        await using var client = await _mcp.ConnectAsync($"diary-empty-{_tag}", DietPlannerMcp.ReadScope);
        var meals = await McpTestHost.CallAsync<IReadOnlyList<DiaryMealDto>>(client, "get_meal_entries", Range("2026-10-01", "2026-10-31"));
        var summary = await McpTestHost.CallAsync<IReadOnlyList<DailyNutritionDto>>(client, "get_nutrition_summary", Range("2026-10-01", "2026-10-31"));

        meals.ShouldBeEmpty();
        summary.ShouldBeEmpty();
    }

    /// <inheritdoc />

    private static Dictionary<string, object?> Range(string from, string to) => new() { ["from"] = from, ["to"] = to };

    private static async Task PlanMonthAsync(HttpClient rest, string recipe)
    {
        var import = new ImportDto(
            [new ImportProductDto($"{recipe} base", 120m, 4m, 20m, 2m, 3m, "g", null, null)],
            [new ImportRecipeDto(recipe, null, null, 1, null, [new ImportIngredientDto($"{recipe} base", 250m, "g")])],
            [.. Enumerable.Range(1, 31).Select(d => new ImportScheduleDto($"2026-10-{d:00}", [new ImportMealDto("Lunch", recipe, 1m, null)]))]);
        (await rest.PostAsJsonAsync("/api/v1/meals/import", import, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
    }
}
