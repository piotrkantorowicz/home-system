namespace DietPlanner.IntegrationTests.Mcp;

using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.SearchRecipes;
using DietPlanner.IntegrationTests.Infrastructure;
using DietPlanner.Mcp;
using ModelContextProtocol.Client;

/// <summary>Integration tests for <c>preview_plan_import</c>: a whole month previews without writing, invalid plans get paths and no token.</summary>
public sealed class McpPreviewImportTests(DatabaseFixture db) : IClassFixture<DatabaseFixture>
{
    private static readonly string[] SixSlots = ["Breakfast", "Second breakfast", "Lunch", "Snack", "Dinner", "Supper"];

    private readonly McpTestHost _mcp = db.Mcp;
    private readonly string _tag = Guid.CreateVersion7().ToString("N")[^8..];

    /// <summary>A 31-day, 186-meal plan with new products and recipes previews in full, issues a token and writes nothing.</summary>
    [Fact]
    public async Task PreviewPlanImport_FullMonth_DescribesEverythingAndWritesNothing()
    {
        var me = $"pv-month-{_tag}";
        await SetScheduleAsync(me, SixSlots);
        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);

        var result = await PreviewAsync(client, MonthPlan());
        var products = await McpTestHost.CallAsync<CatalogPageDto<CatalogProductDto>>(client, "search_products", new() { ["query"] = _tag });
        var meals = await McpTestHost.CallAsync<IReadOnlyList<DiaryMealDto>>(client, "get_meal_entries", new() { ["from"] = "2026-10-01", ["to"] = "2026-10-31" });

        result.Preview.CanExecute.ShouldBeTrue();
        result.Preview.Counts.ShouldNotBeNull().ShouldSatisfyAllConditions(
            c => c.ProductsToCreate.ShouldBe(2),
            c => c.RecipesToCreate.ShouldBe(6),
            c => c.MealEntriesToCreate.ShouldBe(186));
        result.Preview.Days.Count.ShouldBe(31);
        result.Preview.Days[0].Meals.Select(m => m.Slot).ShouldBe(SixSlots);
        result.Preview.ProductsWithUnknownNutrition.ShouldBe([$"Milk {_tag}"]);
        result.PreviewToken.ShouldNotBeNullOrWhiteSpace();
        products.TotalCount.ShouldBe(0);
        meals.ShouldBeEmpty();
    }

    /// <summary>An invalid plan returns indexed problems and no token.</summary>
    [Fact]
    public async Task PreviewPlanImport_InvalidPlan_ReturnsPathsAndNoToken()
    {
        var me = $"pv-invalid-{_tag}";
        await SetScheduleAsync(me, "Lunch");
        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);
        var plan = new ImportDto([], [], [
            new ImportScheduleDto("2026-10-01", [new ImportMealDto("Lunch", $"Missing {_tag}", 1m, null)]),
            new ImportScheduleDto("2026-10-02", [new ImportMealDto("Brunch", $"Missing {_tag}", 1m, null)]),
        ]);

        var result = await PreviewAsync(client, plan);

        result.Preview.CanExecute.ShouldBeFalse();
        result.PreviewToken.ShouldBeNull();
        result.Preview.Issues.ShouldContain(i => i.Severity == "error" && i.Path == "schedule[0].meals[0].recipe");
        result.Preview.Issues.ShouldContain(i => i.Severity == "error" && i.Path == "schedule[1].meals[0].type");
    }

    /// <summary>The codes and values are for the UI's own texts, so an assistant gets the readable finding only.</summary>
    [Fact]
    public async Task PreviewPlanImport_Issue_HasTheMessageWithoutCodeAndValues()
    {
        var me = $"pv-issue-{_tag}";
        await SetScheduleAsync(me, "Lunch");
        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);
        var plan = new ImportDto([], [], [new ImportScheduleDto("2026-10-01", [new ImportMealDto("Lunch", $"Missing {_tag}", 1m, null)])]);

        var result = await McpTestHost.CallAsync<JsonElement>(
            client, "preview_plan_import", new() { ["plan"] = plan });

        var issue = result.GetProperty("preview").GetProperty("issues").EnumerateArray().ShouldHaveSingleItem();
        issue.EnumerateObject().Select(p => p.Name).ShouldBe(["severity", "category", "path", "item", "message", "resolution"]);
        issue.GetProperty("message").GetString().ShouldBe($"Recipe 'Missing {_tag}' is neither defined in the import nor in your catalog.");
    }

    /// <summary>The fingerprint changes when the plan or the options change, and stays put for an identical request.</summary>
    [Fact]
    public async Task PreviewPlanImport_Fingerprint_TracksPayloadAndOptions()
    {
        var me = $"pv-fp-{_tag}";
        await SetScheduleAsync(me, SixSlots);
        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);
        var plan = MonthPlan();
        var changed = plan with { Schedule = [.. plan.Schedule!.Take(30)] };

        var first = await PreviewAsync(client, plan);
        var again = await PreviewAsync(client, plan);
        var shorter = await PreviewAsync(client, changed);
        var appending = await PreviewAsync(client, plan, appendToOccupiedSlots: true);

        again.Preview.Fingerprint.ShouldBe(first.Preview.Fingerprint);
        shorter.Preview.Fingerprint.ShouldNotBe(first.Preview.Fingerprint);
        appending.Preview.Fingerprint.ShouldNotBe(first.Preview.Fingerprint);
    }

    /// <summary>A snack does not occupy its slot, so a strict import can still plan a meal there.</summary>
    [Fact]
    public async Task PreviewPlanImport_SlotWithSnackOnly_IsFree()
    {
        var ct = TestContext.Current.CancellationToken;
        var me = $"pv-snack-{_tag}";
        var rest = _mcp.Rest(me);
        await SetScheduleAsync(me, SixSlots);
        var schedule = (await rest.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", ct)).ShouldNotBeNull();
        var product = await rest.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"Banana {_tag}", 100m, null, null, null, null, "g", null, null), ct);
        product.EnsureSuccessStatusCode();
        (await rest.PostAsJsonAsync("/api/v1/meals/snacks", new RecordSnackRequest(TestClock.Today, schedule.Slots[0].Id,
            [new ActualProductRequest(await product.Content.ReadFromJsonAsync<Guid>(ct), 50m, "g")]), ct)).EnsureSuccessStatusCode();
        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);

        var plan = MonthPlan();
        var preview = await PreviewAsync(client, plan with { Schedule = [plan.Schedule![0] with { Date = TestClock.Today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) }] });

        preview.Preview.Issues.ShouldNotContain(i => i.Severity == "error");
        preview.Preview.CanExecute.ShouldBeTrue();
    }

    /// <summary>Editing a reused recipe after the preview changes the fingerprint, so the old token cannot execute it.</summary>
    [Fact]
    public async Task PreviewPlanImport_Fingerprint_TracksReusedRecipeEdits()
    {
        var me = $"pv-edit-{_tag}";
        var rest = _mcp.Rest(me);
        await SetScheduleAsync(me, "Lunch");
        var recipe = $"Lunch bowl {_tag}";
        (await rest.PostAsJsonAsync("/api/v1/meals/import", new ImportDto(
            [new ImportProductDto($"Rice {_tag}", 130m, 3m, 28m, 0.3m, null, "g", null, null)],
            [new ImportRecipeDto(recipe, null, null, 1, null, [new ImportIngredientDto($"Rice {_tag}", 80m, "g")])],
            []), TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        await using var client = await _mcp.ConnectAsync(me, DietPlannerMcp.ReadScope);
        var plan = new ImportDto([], [], [new ImportScheduleDto("2026-10-01", [new ImportMealDto("Lunch", recipe, 1m, null)])]);

        var before = await PreviewAsync(client, plan);
        var found = await rest.GetFromJsonAsync<JsonElement>($"/api/v1/recipes?Search={recipe}", TestContext.Current.CancellationToken);
        var detail = (await rest.GetFromJsonAsync<RecipeDto>(
            $"/api/v1/recipes/{found.GetProperty("items")[0].GetProperty("id").GetGuid()}", TestContext.Current.CancellationToken))!;
        (await rest.PutAsJsonAsync($"/api/v1/recipes/{detail.Id}", new UpdateRecipeRequest(detail.Name, null, null, 1, null,
            [.. detail.Ingredients.Select(i => new RecipeIngredientRequest(i.ProductId, i.Amount * 2, i.Unit))], null),
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        var after = await PreviewAsync(client, plan);

        before.Preview.CanExecute.ShouldBeTrue();
        after.Preview.Fingerprint.ShouldNotBe(before.Preview.Fingerprint);
    }

    /// <inheritdoc />

    private ImportDto MonthPlan()
        => new(
            [new ImportProductDto($"Oats {_tag}", 380m, 13m, 60m, 7m, 10m, "g", null, null),
             new ImportProductDto($"Milk {_tag}", 64m, null, 4.8m, 3.6m, null, "ml", 1.03m, null)],
            [.. SixSlots.Select(s => new ImportRecipeDto($"{s} bowl {_tag}", null, null, 1, null,
                [new ImportIngredientDto($"Oats {_tag}", 50m, "g"), new ImportIngredientDto($"Milk {_tag}", 200m, "ml")]))],
            [.. Enumerable.Range(1, 31).Select(d => new ImportScheduleDto(
                $"2026-10-{d:00}", [.. SixSlots.Select(s => new ImportMealDto(s, $"{s} bowl {_tag}", 1m, null))]))]);

    private async Task SetScheduleAsync(string subject, params string[] slots)
        => (await _mcp.Rest(subject).PutAsJsonAsync("/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([.. slots.Select((s, i) => new MealSlotRequest(null, s, $"{7 + i:00}:00"))]),
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();

    private static Task<ImportPreviewResultDto> PreviewAsync(McpClient client, ImportDto plan, bool appendToOccupiedSlots = false)
        => McpTestHost.CallAsync<ImportPreviewResultDto>(client, "preview_plan_import", new()
        {
            ["plan"] = plan,
            ["appendToOccupiedSlots"] = appendToOccupiedSlots,
        });
}
