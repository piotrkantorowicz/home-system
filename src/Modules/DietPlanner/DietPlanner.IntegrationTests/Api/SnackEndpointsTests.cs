namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetNutritionSummary;
using DietPlanner.Application.Queries.GetShoppingList;
using DietPlanner.Application.Queries.GetWeeklySummary;
using DietPlanner.Application.Workers;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.Extensions.DependencyInjection;

/// <summary>Snacks without a recipe, and every reader of the diary that has to handle one.</summary>
public sealed class SnackEndpointsTests : IClassFixture<DatabaseFixture>, IAsyncLifetime
{
    private static readonly DateOnly Day = TestClock.Today;
    private static readonly string Range = $"from={Day:yyyy-MM-dd}&to={Day:yyyy-MM-dd}";

    private readonly DatabaseFixture _db;
    private readonly string _subject = $"snack-{Guid.NewGuid():N}";
    private readonly HttpClient _client;
    private Guid _slotId;
    private Guid _banana;
    private Guid _yogurt;
    private Guid _planned;

    /// <summary>Creates the test class instance for one test, with its own user.</summary>
    /// <param name="db">The database container of this class.</param>
    public SnackEndpointsTests(DatabaseFixture db)
    {
        _db = db;
        _client = db.ClientFor(_subject);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Seeds two products of 100 kcal per 100 g and one planned meal with 200 g of the second.</summary>
    public async ValueTask InitializeAsync()
    {
        (await _client.PutAsJsonAsync("/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Lunch", "12:00")]), Ct)).EnsureSuccessStatusCode();
        _slotId = (await _client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct))!.Slots[0].Id;
        _banana = await PostAsync("/api/v1/products", new CreateProductRequest("Banana", 100m, 1m, 20m, 0m, 2m, "g", null, null));
        _yogurt = await PostAsync("/api/v1/products", new CreateProductRequest("Yogurt", 100m, 5m, 5m, 3m, 0m, "g", null, null));
        Guid recipe = await PostAsync("/api/v1/recipes",
            new CreateRecipeRequest("Bowl", null, null, 1, null, [new RecipeIngredientRequest(_yogurt, 200m, "g")]));
        _planned = await PostAsync("/api/v1/meals", new CreateMealEntryRequest(Day, _slotId, recipe, 1m, null, null, 0));
    }

    /// <inheritdoc />
    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    /// <summary>A snack counts as eaten at once, names its products in order, and leaves the planned meal alone.</summary>
    [Fact]
    public async Task POST_Snack_CountsAsEatenAndNotAsPlanned()
    {
        Guid id = await RecordAsync((_yogurt, 50m), (_banana, 120m));

        var meals = await MealsAsync();
        meals.Count.ShouldBe(2);
        MealEntryDto snack = meals[id];
        (snack.RecipeId, snack.RecipeName, snack.RecipeImage, snack.Status).ShouldBe((null, null, null, "Modified"));
        snack.ActualProducts.Select(p => p.ProductName).ShouldBe(["Yogurt", "Banana"]);
        (snack.Calories, snack.PlannedCalories).ShouldBe((170m, 0m));
        meals[_planned].Status.ShouldBe("Planned");
        (await EatenCaloriesAsync()).ShouldBe(170m);
    }

    /// <summary>A repeated request returns the snack already saved, and its calories count once.</summary>
    [Fact]
    public async Task POST_Snack_RepeatedWithSameRequestId_RecordsItOnce()
    {
        var request = new RecordSnackRequest(Day, _slotId, [new(_banana, 120m, "g")], ClientRequestId: Guid.NewGuid());

        Guid first = await PostAsync("/api/v1/meals/snacks", request);
        Guid second = await PostAsync("/api/v1/meals/snacks", request);

        second.ShouldBe(first);
        (await MealsAsync()).Keys.ShouldBe([_planned, first], ignoreOrder: true);
        (await EatenCaloriesAsync()).ShouldBe(120m);
    }

    /// <summary>The same snack eaten twice is two requests, so both count.</summary>
    [Fact]
    public async Task POST_Snack_SameFieldsWithNewRequestId_RecordsBoth()
    {
        var request = new RecordSnackRequest(Day, _slotId, [new(_banana, 120m, "g")], ClientRequestId: Guid.NewGuid());

        Guid first = await PostAsync("/api/v1/meals/snacks", request);
        Guid second = await PostAsync("/api/v1/meals/snacks", request with { ClientRequestId = Guid.NewGuid() });

        second.ShouldNotBe(first);
        (await EatenCaloriesAsync()).ShouldBe(240m);
    }

    /// <summary>A request id belongs to one snack: another one under it is refused, not taken for a repeat.</summary>
    [Fact]
    public async Task POST_Snack_OtherProductsWithSameRequestId_Returns409()
    {
        var request = new RecordSnackRequest(Day, _slotId, [new(_banana, 120m, "g")], ClientRequestId: Guid.NewGuid());
        await PostAsync("/api/v1/meals/snacks", request);

        var changed = await _client.PostAsJsonAsync("/api/v1/meals/snacks",
            request with { Products = [new(_banana, 200m, "g")] }, Ct);

        changed.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await EatenCaloriesAsync()).ShouldBe(120m);
    }

    /// <summary>An empty request id names no request, so it is refused instead of matching every other snack sent with it.</summary>
    [Fact]
    public async Task POST_Snack_EmptyRequestId_Returns400()
    {
        var response = await _client.PostAsJsonAsync("/api/v1/meals/snacks",
            new RecordSnackRequest(Day, _slotId, [new(_banana, 120m, "g")], ClientRequestId: Guid.Empty), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await MealsAsync()).Keys.ShouldBe([_planned]);
    }

    /// <summary>An edit replaces the snack and its figures; a product edited later does not change them.</summary>
    [Fact]
    public async Task PUT_Snack_ChangesIt_AndLaterProductEditsDoNot()
    {
        Guid id = await RecordAsync((_banana, 120m));

        var update = await _client.PutAsJsonAsync($"/api/v1/meals/snacks/{id}",
            new UpdateSnackRequest(Day, _slotId, [new(_banana, 200m, "g")], "ripe", new TimeOnly(16, 0)), Ct);
        (await _client.PutAsJsonAsync($"/api/v1/products/{_banana}",
            new UpdateProductRequest("Banana", 300m, 1m, 20m, 0m, 2m, "g", null, null), Ct)).EnsureSuccessStatusCode();

        update.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        MealEntryDto snack = (await MealsAsync())[id];
        (snack.Calories, snack.Notes, snack.MealTime).ShouldBe((200m, "ripe", new TimeOnly(16, 0)));
    }

    /// <summary>A deleted snack is gone from the diary and the eaten figures.</summary>
    [Fact]
    public async Task DELETE_Snack_RemovesItsFigures()
    {
        Guid id = await RecordAsync((_banana, 120m));

        var delete = await _client.DeleteAsync($"/api/v1/meals/{id}", Ct);

        delete.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await MealsAsync()).ShouldNotContainKey(id);
        (await EatenCaloriesAsync()).ShouldBe(0m);
    }

    /// <summary>Reset is refused and changes nothing; so is editing a planned meal as a snack.</summary>
    [Fact]
    public async Task Reset_OfSnack_AndSnackEditOfPlannedMeal_Return422()
    {
        Guid id = await RecordAsync((_banana, 120m));

        var reset = await _client.PatchAsync($"/api/v1/meals/{id}/reset", null, Ct);
        var edit = await _client.PutAsJsonAsync($"/api/v1/meals/snacks/{_planned}", new UpdateSnackRequest(Day, _slotId, [new(_banana, 1m, "g")]), Ct);

        reset.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        edit.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await MealsAsync())[id].ActualProducts.ShouldHaveSingleItem();
    }

    /// <summary>A snack needs a product, a valid amount, and a product and slot the caller has.</summary>
    [Fact]
    public async Task POST_Snack_WithBadInput_IsRefused()
    {
        (await PostSnackAsync(_slotId)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await PostSnackAsync(_slotId, new ActualProductRequest(_banana, 0m, "g"))).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await PostSnackAsync(_slotId, new ActualProductRequest(Guid.NewGuid(), 1m, "g"))).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await PostSnackAsync(Guid.NewGuid(), new ActualProductRequest(_banana, 1m, "g"))).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>A snack can be dated tomorrow by UTC, for zones ahead of it, but not later.</summary>
    [Fact]
    public async Task Snack_AfterTomorrow_Returns400()
    {
        Guid id = await RecordAsync((_banana, 120m));
        ActualProductRequest[] products = [new(_banana, 120m, "g")];

        var tomorrow = await _client.PostAsJsonAsync("/api/v1/meals/snacks", new RecordSnackRequest(Day.AddDays(1), _slotId, products), Ct);
        var later = await _client.PostAsJsonAsync("/api/v1/meals/snacks", new RecordSnackRequest(Day.AddDays(2), _slotId, products), Ct);
        var moved = await _client.PutAsJsonAsync($"/api/v1/meals/snacks/{id}", new UpdateSnackRequest(Day.AddDays(2), _slotId, products), Ct);

        tomorrow.StatusCode.ShouldBe(HttpStatusCode.Created);
        later.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        moved.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>Nothing is bought for a snack; the planned meal keeps its rows.</summary>
    [Fact]
    public async Task ShoppingList_LeavesSnackOut()
    {
        await RecordAsync((_banana, 120m), (_yogurt, 50m));

        var list = await _client.GetFromJsonAsync<List<ShoppingListItemDto>>($"/api/v1/meals/shopping-list?{Range}", Ct);

        ShoppingListItemDto row = list.ShouldNotBeNull().ShouldHaveSingleItem();
        (row.ProductId, row.TotalAmount).ShouldBe((_yogurt, 200m));
    }

    /// <summary>Both weekly summaries count the calories of a snack, but not as a planned or completed meal.</summary>
    [Fact]
    public async Task WeeklySummary_CountsCaloriesButNoMeal()
    {
        await RecordAsync((_banana, 120m));

        var weekly = await _client.GetFromJsonAsync<WeeklySummaryDto>(
            $"/api/v1/weekly-summary?weekStart={Day.AddDays(-6):yyyy-MM-dd}&weekEnd={Day:yyyy-MM-dd}", Ct);
        await using var scope = new DietPlannerWebApplicationFactory(_db.ConnectionString).Services.CreateAsyncScope();
        WeeklyStats stats = await scope.ServiceProvider.GetRequiredService<IWeeklySummaryCandidateQueries>()
            .GetStatsAsync(TestAuthHandler.PersonIdFor(_subject), Day.AddDays(-6), Day, Ct);

        (weekly!.TotalKcal, weekly.MealsPlanned, weekly.MealsCompleted).ShouldBe((120, 1, 0));
        (stats.TotalKcal, stats.MealsPlanned, stats.MealsCompleted).ShouldBe((120, 1, 0));
    }

    /// <summary>A planned meal is reported as missed, a snack in the same slot never is.</summary>
    [Fact]
    public async Task MealReminders_LeaveSnackOut()
    {
        (await _client.PutAsJsonAsync("/api/v1/diet-reminder-settings", new
        {
            mealRemindersEnabled = true,
            mealReminderLeadTimeMinutes = 15,
            mealMissedGraceMinutes = 30,
            waterRemindersEnabled = false,
            waterReminderIntervalMinutes = 60,
            waterWindowStart = "06:00:00",
            waterWindowEnd = "22:00:00",
            weeklySummaryEnabled = false,
            weeklySummaryDayOfWeek = 0,
            weeklySummaryTimeOfDay = "08:00:00",
            goalAlertsEnabled = false,
        }, Ct)).EnsureSuccessStatusCode();
        Guid snack = await RecordAsync((_banana, 120m));

        await using var scope = new DietPlannerWebApplicationFactory(_db.ConnectionString).Services.CreateAsyncScope();
        var missed = await scope.ServiceProvider.GetRequiredService<IMealReminderCandidateQueries>()
            .GetMissedRemindersAsync(Day.ToDateTime(new TimeOnly(18, 0), DateTimeKind.Utc), Ct);

        var ids = missed.Select(m => m.MealEntryId).ToList();
        ids.ShouldContain(_planned);
        ids.ShouldNotContain(snack);
    }

    private Task<HttpResponseMessage> PostSnackAsync(Guid slotId, params ActualProductRequest[] products)
        => _client.PostAsJsonAsync("/api/v1/meals/snacks", new RecordSnackRequest(Day, slotId, products), Ct);

    private Task<Guid> RecordAsync(params (Guid Product, decimal Grams)[] products)
        => PostAsync("/api/v1/meals/snacks",
            new RecordSnackRequest(Day, _slotId, [.. products.Select(p => new ActualProductRequest(p.Product, p.Grams, "g"))]));

    private async Task<Dictionary<Guid, MealEntryDto>> MealsAsync()
        => (await _client.GetFromJsonAsync<List<MealEntryDto>>($"/api/v1/meals?{Range}", Ct))!.ToDictionary(m => m.Id);

    private async Task<decimal> EatenCaloriesAsync()
        => (await _client.GetFromJsonAsync<List<DailyNutritionDto>>($"/api/v1/meals/nutrition-summary?{Range}", Ct))!.Sum(d => d.Calories);

    private async Task<Guid> PostAsync<T>(string url, T body)
    {
        var response = await _client.PostAsJsonAsync(url, body, Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }
}
