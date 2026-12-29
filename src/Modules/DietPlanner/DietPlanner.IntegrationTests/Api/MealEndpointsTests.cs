namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetShoppingList;
using DietPlanner.Application.Queries.SearchRecipes;
using DietPlanner.IntegrationTests.Infrastructure;
using Shared.Abstractions.Core.Pagination;

/// <summary>HTTP integration tests for the <c>Meal</c> endpoints: request → dispatcher → handler → PostgreSQL (Testcontainers) → response.</summary>
public sealed class MealEndpointsTests : IClassFixture<DatabaseFixture>
{
    private readonly DatabaseFixture _db;
    private readonly HttpClient _client;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="db">The shared database container fixture.</param>
    public MealEndpointsTests(DatabaseFixture db)
    {
        _db = db;
        _client = db.ClientFor();
    }

    private HttpClient FreshClient(string userId)
        => _db.ClientFor(userId);

    private static async Task<Guid> EnsureBreakfastSlotAsync(HttpClient client)
    {
        var put = await client.PutAsJsonAsync(
            "/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Breakfast", "07:00")]));
        put.EnsureSuccessStatusCode();

        var schedule = await client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule");
        return schedule!.Slots[0].Id;
    }

    private static async Task<Guid> CreateRecipeAsync(HttpClient client, string name)
    {
        var productResp = await client.PostAsJsonAsync(
            "/api/v1/products",
            new CreateProductRequest($"{name}-prod", 100m, 5m, 10m, 2m, 1m, "g", null, null));
        productResp.EnsureSuccessStatusCode();
        var productId = Guid.Parse((await productResp.Content.ReadAsStringAsync()).Trim('"'));

        var recipeResp = await client.PostAsJsonAsync(
            "/api/v1/recipes",
            new CreateRecipeRequest(
                Name: name,
                Description: null,
                Instructions: null,
                Servings: 1,
                PrepTimeMinutes: 5,
                Ingredients: [new RecipeIngredientRequest(productId, 80m, "g")]));
        recipeResp.EnsureSuccessStatusCode();
        return Guid.Parse((await recipeResp.Content.ReadAsStringAsync()).Trim('"'));
    }

    /// <summary><c>GET</c> meals returns ok.</summary>
    [Fact]
    public async Task GET_Meals_ReturnsOk()
    {
        var response = await _client.GetAsync("/api/v1/meals", TestContext.Current.CancellationToken);
        var body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK, body);
    }

    /// <summary><c>GET</c> nutrition summary returns ok.</summary>
    [Fact]
    public async Task GET_NutritionSummary_ReturnsOk()
    {
        var response = await _client.GetAsync("/api/v1/meals/nutrition-summary", TestContext.Current.CancellationToken);
        var body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK, body);
    }

    /// <summary>With unknown slot id: <c>POST</c> meal entry returns 404.</summary>
    [Fact]
    public async Task POST_MealEntry_WithUnknownSlotId_Returns404()
    {
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Test Recipe {Guid.NewGuid():N}");

        var response = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(
                Date: TestClock.Today,
                MealSlotId: Guid.NewGuid(),
                RecipeId: recipeId,
                Servings: 1m,
                Notes: null,
                MealTime: null,
                SequenceOrder: 0), cancellationToken: TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>A repeated request returns the meal already planned; the same meal under a new request id is planned again.</summary>
    [Fact]
    public async Task POST_MealEntry_RepeatedWithSameRequestId_PlansItOnce()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Test Recipe {Guid.NewGuid():N}");
        var request = new CreateMealEntryRequest(TestClock.Today, slotId, recipeId, 1m, null, null, null, ClientRequestId: Guid.NewGuid());

        Guid first = await PlanAsync(request);
        Guid repeated = await PlanAsync(request);
        Guid onPurpose = await PlanAsync(request with { ClientRequestId = Guid.NewGuid() });

        repeated.ShouldBe(first);
        var meals = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct);
        meals.ShouldNotBeNull().Select(m => m.Id).ShouldBe([first, onPurpose], ignoreOrder: true);

        async Task<Guid> PlanAsync(CreateMealEntryRequest body)
        {
            var response = await client.PostAsJsonAsync("/api/v1/meals", body, ct);
            response.StatusCode.ShouldBe(HttpStatusCode.Created);
            return await response.Content.ReadFromJsonAsync<Guid>(ct);
        }
    }

    /// <summary>An empty request id names no request, so it is refused instead of matching every other meal sent with it.</summary>
    [Fact]
    public async Task POST_MealEntry_EmptyRequestId_Returns400()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Test Recipe {Guid.NewGuid():N}");

        var response = await client.PostAsJsonAsync("/api/v1/meals",
            new CreateMealEntryRequest(TestClock.Today, slotId, recipeId, 1m, null, null, null, ClientRequestId: Guid.Empty), ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var meals = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct);
        meals.ShouldNotBeNull().ShouldBeEmpty();
    }

    /// <summary>Deleting slot with entries: <c>PUT</c> meal schedule returns 422.</summary>
    [Fact]
    public async Task PUT_MealSchedule_DeletingSlotWithEntries_Returns422()
    {
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Test Recipe {Guid.NewGuid():N}");

        var mealResp = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(
                Date: TestClock.Today,
                MealSlotId: slotId,
                RecipeId: recipeId,
                Servings: 1m,
                Notes: null,
                MealTime: null,
                SequenceOrder: 0), cancellationToken: TestContext.Current.CancellationToken);
        mealResp.StatusCode.ShouldBe(HttpStatusCode.Created);

        // Now try to replace the schedule with a different slot — should fail because
        // the original slot has an entry.
        var deleteResp = await client.PutAsJsonAsync("/api/v1/meal-schedule", new UpdateMealScheduleRequest([new MealSlotRequest(null, "Lunch", "12:00")]), cancellationToken: TestContext.Current.CancellationToken);

        deleteResp.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        var problem = await deleteResp.Content.ReadFromJsonAsync<JsonElement>(TestContext.Current.CancellationToken);
        problem.GetProperty("code").GetString().ShouldBe("diet_planner.meal_slot_in_use");
        problem.GetProperty("errors").GetProperty("Slots").EnumerateArray().Select(x => x.GetGuid()).ShouldBe([slotId]);
        var kept = await client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", TestContext.Current.CancellationToken);
        kept.ShouldNotBeNull().Slots.ShouldHaveSingleItem().Id.ShouldBe(slotId);
    }

    /// <summary><c>GET</c> meals computes non zero nutrition from recipe ingredients.</summary>
    [Fact]
    public async Task GET_Meals_ComputesNonZeroNutritionFromRecipeIngredients()
    {
        // Regression: GetMealEntriesQueryHandler used to project r.Ingredients in EF,
        // which silently returned an empty list because Recipe exposes the navigation
        // as `IReadOnlyCollection<RecipeIngredient> => _ingredients.AsReadOnly()` —
        // EF can't translate AsReadOnly() in an expression tree. Per-meal calories
        // came back as 0 for every entry until the day view rendered them as "0 kcal".
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"NutritionRecipe-{Guid.NewGuid():N}");
        var date = TestClock.Today;

        var createResp = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(date, slotId, recipeId, 1m, null, null, 0), cancellationToken: TestContext.Current.CancellationToken);
        createResp.StatusCode.ShouldBe(HttpStatusCode.Created);

        // CreateRecipeAsync seeds: product 100 kcal/100g, recipe with 80 g, servings=1.
        // Meal eats 1 serving → 80 g × 100 kcal/100 g × (1/1) = 80 kcal.
        var meals = await client.GetFromJsonAsync<List<MealEntryDto>>($"/api/v1/meals?From={date:yyyy-MM-dd}&To={date:yyyy-MM-dd}", cancellationToken: TestContext.Current.CancellationToken);

        meals.ShouldNotBeNull();
        var meal = meals.Single(m => m.RecipeId == recipeId);
        meal.Calories.ShouldBe(80m);
    }

    /// <summary>Ingredients in pieces and millilitres: the recipe page, recipe list and meal plan show the same calories.</summary>
    [Fact]
    public async Task RecipeInPiecesAndMillilitres_HasSameCaloriesOnDetailListAndMealPlan()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var name = $"Omelette-{Guid.NewGuid():N}";
        var eggs = await CreateAsync("products", new CreateProductRequest($"{name}-egg", 160m, 12m, 1m, 11m, 0m, "piece", null, 50m));
        var milk = await CreateAsync("products", new CreateProductRequest($"{name}-milk", 50m, 3m, 5m, 2m, 0m, "ml", 1.04m, null));
        var recipeId = await CreateAsync("recipes", new CreateRecipeRequest(
            Name: name,
            Description: null,
            Instructions: null,
            Servings: 2,
            PrepTimeMinutes: 5,
            Ingredients: [new RecipeIngredientRequest(eggs, 3m, "piece"), new RecipeIngredientRequest(milk, 250m, "ml")]));
        var date = TestClock.Today;
        await CreateAsync("meals", new CreateMealEntryRequest(date, slotId, recipeId, 1m, null, null, 0));

        var detail = await client.GetFromJsonAsync<RecipeDto>($"/api/v1/recipes/{recipeId}", ct);
        var list = await client.GetFromJsonAsync<PagedList<RecipeDto>>($"/api/v1/recipes?search={name}", ct);
        var meals = await client.GetFromJsonAsync<List<MealEntryDto>>($"/api/v1/meals?From={date:yyyy-MM-dd}&To={date:yyyy-MM-dd}", ct);

        // 3 × 50 g × 160 kcal/100 g + 250 ml × 1.04 g/ml × 50 kcal/100 g = 240 + 130 = 370 kcal for 2 servings.
        detail!.NutritionPerServing!.Calories.ShouldBe(185m);
        detail.TotalNutrition!.Calories.ShouldBe(370m);
        list!.Items.ShouldHaveSingleItem().NutritionPerServing.ShouldBe(detail.NutritionPerServing);
        meals.ShouldNotBeNull().Single(m => m.RecipeId == recipeId).Calories.ShouldBe(185m);

        async Task<Guid> CreateAsync<T>(string path, T body)
        {
            var response = await client.PostAsJsonAsync($"/api/v1/{path}", body, ct);
            response.EnsureSuccessStatusCode();
            return Guid.Parse((await response.Content.ReadAsStringAsync(ct)).Trim('"'));
        }
    }

    /// <summary><c>GET</c> shopping list returns ok.</summary>
    [Fact]
    public async Task GET_ShoppingList_ReturnsOk()
    {
        var response = await _client.GetAsync("/api/v1/meals/shopping-list", TestContext.Current.CancellationToken);
        var body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK, body);
    }

    /// <summary><c>GET</c> shopping list aggregates planned ingredients across entries.</summary>
    [Fact]
    public async Task GET_ShoppingList_AggregatesPlannedIngredientsAcrossEntries()
    {
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"ShoppingRecipe-{Guid.NewGuid():N}");
        var date = TestClock.Today;

        // Recipe (servings=1) has one ingredient at 80g. Two meal entries: 1 serving + 2 servings.
        // Expect aggregated total = 80 * 1 + 80 * 2 = 240g for the single product.
        var first = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(date, slotId, recipeId, 1m, null, null, 0), cancellationToken: TestContext.Current.CancellationToken);
        first.StatusCode.ShouldBe(HttpStatusCode.Created);

        var second = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(date, slotId, recipeId, 2m, null, null, 1), cancellationToken: TestContext.Current.CancellationToken);
        second.StatusCode.ShouldBe(HttpStatusCode.Created);

        var items = await client.GetFromJsonAsync<List<ShoppingListItemDto>>($"/api/v1/meals/shopping-list?From={date:yyyy-MM-dd}&To={date:yyyy-MM-dd}", cancellationToken: TestContext.Current.CancellationToken);

        items.ShouldNotBeNull();
        items.Count.ShouldBe(1);

        var item = items.Single();
        item.TotalAmount.ShouldBe(240m);
        item.Unit.ShouldBe("g");
        item.ProductName.ShouldNotBeNullOrWhiteSpace();
    }

    /// <summary><c>GET</c> shopping list leaves out a meal that was replaced.</summary>
    [Fact]
    public async Task GET_ShoppingList_LeavesOutAReplacedMeal()
    {
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var plannedRecipeId = await CreateRecipeAsync(client, $"PlannedRecipe-{Guid.NewGuid():N}");
        var date = TestClock.Today;

        var mealResp = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(date, slotId, plannedRecipeId, 1m, null, null, 0), cancellationToken: TestContext.Current.CancellationToken);
        mealResp.StatusCode.ShouldBe(HttpStatusCode.Created);
        var mealId = Guid.Parse((await mealResp.Content.ReadAsStringAsync(TestContext.Current.CancellationToken)).Trim('"'));

        var replacementRecipeId = await CreateRecipeAsync(client, $"ReplacementRecipe-{Guid.NewGuid():N}");
        var overrideResp = await client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(replacementRecipeId, []), cancellationToken: TestContext.Current.CancellationToken);
        overrideResp.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var items = await client.GetFromJsonAsync<List<ShoppingListItemDto>>($"/api/v1/meals/shopping-list?From={date:yyyy-MM-dd}&To={date:yyyy-MM-dd}", cancellationToken: TestContext.Current.CancellationToken);

        items.ShouldNotBeNull();
        items.ShouldBeEmpty();
    }

    /// <summary><c>GET</c> shopping list empty range and returns empty.</summary>
    [Fact]
    public async Task GET_ShoppingList_EmptyRange_ReturnsEmpty()
    {
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        var farFuture = TestClock.Today.AddYears(10);

        var items = await client.GetFromJsonAsync<List<ShoppingListItemDto>>($"/api/v1/meals/shopping-list?From={farFuture:yyyy-MM-dd}&To={farFuture:yyyy-MM-dd}", cancellationToken: TestContext.Current.CancellationToken);

        items.ShouldNotBeNull();
        items.ShouldBeEmpty();
    }

    /// <summary>Renaming slot in place: <c>PUT</c> meal schedule preserves entries.</summary>
    [Fact]
    public async Task PUT_MealSchedule_RenamingSlotInPlace_PreservesEntries()
    {
        var client = FreshClient($"meal-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Test Recipe {Guid.NewGuid():N}");

        var mealResp = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(
                Date: TestClock.Today,
                MealSlotId: slotId,
                RecipeId: recipeId,
                Servings: 1m,
                Notes: null,
                MealTime: null,
                SequenceOrder: 0), cancellationToken: TestContext.Current.CancellationToken);
        mealResp.StatusCode.ShouldBe(HttpStatusCode.Created);

        var renameResp = await client.PutAsJsonAsync("/api/v1/meal-schedule", new UpdateMealScheduleRequest([new MealSlotRequest(slotId, "Brunch", "10:00")]), cancellationToken: TestContext.Current.CancellationToken);
        renameResp.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var schedule = await client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", cancellationToken: TestContext.Current.CancellationToken);
        schedule!.Slots.Single().Id.ShouldBe(slotId);
        schedule.Slots.Single().Name.ShouldBe("Brunch");
    }
}
