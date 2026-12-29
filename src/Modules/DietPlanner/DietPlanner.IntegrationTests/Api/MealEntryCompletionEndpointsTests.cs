namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetNutritionSummary;
using DietPlanner.IntegrationTests.Infrastructure;

/// <summary>HTTP integration tests for the <c>MealEntryCompletion</c> endpoints: request → dispatcher → handler → PostgreSQL (Testcontainers) → response.</summary>
public sealed class MealEntryCompletionEndpointsTests : IClassFixture<DatabaseFixture>
{
    private static readonly DateOnly Today = TestClock.Today;

    private readonly DatabaseFixture _db;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="db">The shared database container fixture.</param>
    public MealEntryCompletionEndpointsTests(DatabaseFixture db) => _db = db;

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

    private static async Task<Guid> CreateRecipeAsync(HttpClient client, string name, decimal grams = 80m)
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
                Ingredients: [new RecipeIngredientRequest(productId, grams, "g")]));
        recipeResp.EnsureSuccessStatusCode();
        return Guid.Parse((await recipeResp.Content.ReadAsStringAsync()).Trim('"'));
    }

    private static async Task<Guid> CreateProductAsync(HttpClient client, string name)
    {
        var productResp = await client.PostAsJsonAsync(
            "/api/v1/products",
            new CreateProductRequest(name, 200m, 10m, 20m, 5m, 2m, "g", null, null));
        productResp.EnsureSuccessStatusCode();
        return Guid.Parse((await productResp.Content.ReadAsStringAsync()).Trim('"'));
    }

    private static async Task<Guid> CreateMealAsync(
        HttpClient client, Guid slotId, Guid recipeId, decimal servings = 1m, int daysFromToday = 0)
    {
        var resp = await client.PostAsJsonAsync(
            "/api/v1/meals",
            new CreateMealEntryRequest(
                Date: Today.AddDays(daysFromToday),
                MealSlotId: slotId,
                RecipeId: recipeId,
                Servings: servings,
                Notes: null,
                MealTime: null,
                SequenceOrder: 0));
        resp.EnsureSuccessStatusCode();
        var body = await resp.Content.ReadAsStringAsync();
        return Guid.Parse(body.Trim('"'));
    }

    /// <summary><c>GET</c> meals includes per entry macros.</summary>
    [Fact]
    public async Task GET_Meals_IncludesPerEntryMacros()
    {
        // Recipe ingredient: 80g of a product with 100 kcal/100g + macros, 1 serving.
        // Expected per-meal: 80g × 1.0 kcal/g = 80 kcal.
        var client = FreshClient($"macros-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Recipe {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, recipeId);

        var entries = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", cancellationToken: TestContext.Current.CancellationToken);
        var entry = entries!.Single(e => e.Id == mealId);

        entry.Calories.ShouldBe(80m);
        entry.Protein.ShouldBe(4m);
        entry.Carbs.ShouldBe(8m);
        entry.Fat.ShouldBe(1.6m);
        entry.Fiber.ShouldBe(0.8m);
    }

    /// <summary>Modified entry: <c>GET</c> meals uses actual macros.</summary>
    [Fact]
    public async Task GET_Meals_ModifiedEntry_UsesActualMacros()
    {
        var client = FreshClient($"macros-mod-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var plannedRecipe = await CreateRecipeAsync(client, $"Planned {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, plannedRecipe);
        var snackId = await CreateProductAsync(client, $"Snack {Guid.NewGuid():N}");

        // Override with a 50g ad-hoc snack: 200 kcal/100g × 50g = 100 kcal.
        var resp = await client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(null, [new ActualProductRequest(snackId, 50m, "g")]), cancellationToken: TestContext.Current.CancellationToken);
        resp.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var entries = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", cancellationToken: TestContext.Current.CancellationToken);
        var entry = entries!.Single(e => e.Id == mealId);

        entry.Status.ShouldBe("Modified");
        entry.Calories.ShouldBe(100m);
    }

    /// <summary>Happy path: <c>PATCH</c> complete returns 204 and marks done.</summary>
    [Fact]
    public async Task PATCH_Complete_HappyPath_Returns204AndMarksDone()
    {
        var client = FreshClient($"complete-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Recipe {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, recipeId);

        var resp = await client.PatchAsync($"/api/v1/meals/{mealId}/complete", null, TestContext.Current.CancellationToken);
        resp.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var entries = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", cancellationToken: TestContext.Current.CancellationToken);
        entries!.Single(e => e.Id == mealId).Status.ShouldBe("Done");
    }

    /// <summary>On unknown entry: <c>PATCH</c> complete returns 404.</summary>
    [Fact]
    public async Task PATCH_Complete_OnUnknownEntry_Returns404()
    {
        var client = FreshClient($"complete-{Guid.NewGuid():N}");

        var resp = await client.PatchAsync($"/api/v1/meals/{Guid.NewGuid()}/complete", null, TestContext.Current.CancellationToken);

        resp.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>On modified entry: <c>PATCH</c> complete returns 422.</summary>
    [Fact]
    public async Task PATCH_Complete_OnModifiedEntry_Returns422()
    {
        var client = FreshClient($"complete-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Recipe {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, recipeId);

        var altRecipe = await CreateRecipeAsync(client, $"Alt {Guid.NewGuid():N}");
        var overrideResp = await client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(altRecipe, []), cancellationToken: TestContext.Current.CancellationToken);
        overrideResp.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var resp = await client.PatchAsync($"/api/v1/meals/{mealId}/complete", null, TestContext.Current.CancellationToken);
        resp.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
    }

    /// <summary>With recipe only: <c>PATCH</c> override returns 204 and modifies entry.</summary>
    [Fact]
    public async Task PATCH_Override_WithRecipeOnly_Returns204AndModifiesEntry()
    {
        var client = FreshClient($"override-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var plannedRecipe = await CreateRecipeAsync(client, $"Planned {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, plannedRecipe);
        var actualRecipe = await CreateRecipeAsync(client, $"Actual {Guid.NewGuid():N}");

        var resp = await client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(actualRecipe, []), cancellationToken: TestContext.Current.CancellationToken);
        resp.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var entries = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", cancellationToken: TestContext.Current.CancellationToken);
        var entry = entries!.Single(e => e.Id == mealId);
        entry.Status.ShouldBe("Modified");
        entry.ActualRecipe!.Id.ShouldBe(actualRecipe);
    }

    /// <summary>With products only: <c>PATCH</c> override returns 204 and stores products.</summary>
    [Fact]
    public async Task PATCH_Override_WithProductsOnly_Returns204AndStoresProducts()
    {
        var client = FreshClient($"override-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Recipe {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, recipeId);
        var snackId = await CreateProductAsync(client, $"Snack {Guid.NewGuid():N}");

        var resp = await client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(null, [new ActualProductRequest(snackId, 50m, "g")]), cancellationToken: TestContext.Current.CancellationToken);
        resp.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var entries = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", cancellationToken: TestContext.Current.CancellationToken);
        var entry = entries!.Single(e => e.Id == mealId);
        entry.Status.ShouldBe("Modified");
        entry.ActualProducts.Count.ShouldBe(1);
        entry.ActualProducts.Single().ProductId.ShouldBe(snackId);
    }

    /// <summary>Products come back in the order they were entered, and a save in another order replaces it.</summary>
    [Fact]
    public async Task PATCH_Override_WithSeveralProducts_KeepsTheirOrder()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = FreshClient($"override-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Recipe {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, recipeId);
        List<Guid> products = [];
        for (var i = 0; i < 6; i++)
            products.Add(await CreateProductAsync(client, $"Snack {i} {Guid.NewGuid():N}"));
        Guid[] entered = [.. products];
        Guid[] reordered = [entered[3], entered[0], entered[5], entered[1], entered[4], entered[2]];

        foreach (Guid[] order in new[] { entered, reordered })
        {
            (await client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override",
                new OverrideMealEntryRequest(null, [.. order.Select(id => new ActualProductRequest(id, 50m, "g"))]), ct)).EnsureSuccessStatusCode();

            var meals = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct);
            meals!.Single(m => m.Id == mealId).ActualProducts.Select(p => p.ProductId).ShouldBe(order);
        }
    }

    /// <summary>With empty body: <c>PATCH</c> override returns 400.</summary>
    [Fact]
    public async Task PATCH_Override_WithEmptyBody_Returns400()
    {
        var client = FreshClient($"override-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Recipe {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, recipeId);

        var resp = await client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(null, []), cancellationToken: TestContext.Current.CancellationToken);

        resp.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>With foreign product: <c>PATCH</c> override returns 404.</summary>
    [Fact]
    public async Task PATCH_Override_WithForeignProduct_Returns404()
    {
        var ownerClient = FreshClient($"owner-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(ownerClient);
        var recipeId = await CreateRecipeAsync(ownerClient, $"Recipe {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(ownerClient, slotId, recipeId);

        var foreignClient = FreshClient($"foreign-{Guid.NewGuid():N}");
        var foreignProductId = await CreateProductAsync(foreignClient, $"Foreign {Guid.NewGuid():N}");

        var resp = await ownerClient.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(null, [new ActualProductRequest(foreignProductId, 50m, "g")]), cancellationToken: TestContext.Current.CancellationToken);

        resp.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>
    /// Saving an entry again whose recorded recipe or product was deleted names that item by its id, and works once it is
    /// taken out.
    /// </summary>
    [Fact]
    public async Task PATCH_Override_WithDeletedItem_NamesItUntilItIsRemoved()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = FreshClient($"override-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        // In the past: a recipe in use today or later cannot be deleted.
        var mealId = await CreateMealAsync(client, slotId, await CreateRecipeAsync(client, $"Planned {Guid.NewGuid():N}"), daysFromToday: -2);
        var recipeId = await CreateRecipeAsync(client, $"Eaten {Guid.NewGuid():N}");
        var gone = await CreateProductAsync(client, $"Gone {Guid.NewGuid():N}");
        var kept = await CreateProductAsync(client, $"Kept {Guid.NewGuid():N}");
        var (goneLine, keptLine) = (new ActualProductRequest(gone, 50m, "g"), new ActualProductRequest(kept, 20m, "g"));
        (await SaveAsync(recipeId, keptLine, goneLine)).EnsureSuccessStatusCode();
        (await client.DeleteAsync($"/api/v1/recipes/{recipeId}", ct)).EnsureSuccessStatusCode();
        (await client.DeleteAsync($"/api/v1/products/{gone}", ct)).EnsureSuccessStatusCode();

        var withRecipe = await SaveAsync(recipeId, keptLine, goneLine);
        var withProduct = await SaveAsync(null, keptLine, goneLine);
        var without = await SaveAsync(null, keptLine);

        await ShouldNameAsync(withRecipe, "diet_planner.recipe_unavailable", recipeId);
        await ShouldNameAsync(withProduct, "diet_planner.product_unavailable", gone);
        without.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        Task<HttpResponseMessage> SaveAsync(Guid? recipe, params ActualProductRequest[] products)
            => client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(recipe, products), ct);

        async Task ShouldNameAsync(HttpResponseMessage response, string code, Guid id)
        {
            response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
            var problem = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
            problem.GetProperty("code").GetString().ShouldBe(code);
            problem.GetProperty("resourceId").GetGuid().ShouldBe(id);
        }
    }

    /// <summary>A meal of a deleted recipe stays in the plan and says so, because the recipe cannot be planned again.</summary>
    [Fact]
    public async Task GET_Meals_WithDeletedRecipe_MarksTheMeal()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = FreshClient($"deleted-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        // In the past: a recipe in use today or later cannot be deleted.
        var recipeId = await CreateRecipeAsync(client, $"Gone {Guid.NewGuid():N}");
        await CreateMealAsync(client, slotId, recipeId, daysFromToday: -2);

        var before = (await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct))!.Single();
        (await client.DeleteAsync($"/api/v1/recipes/{recipeId}", ct)).EnsureSuccessStatusCode();
        var after = (await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct))!.Single();

        before.RecipeDeleted.ShouldBeFalse();
        before.RecipeAvailable.ShouldBeTrue();
        after.RecipeDeleted.ShouldBeTrue();
        after.RecipeAvailable.ShouldBeFalse();
        after.RecipeName.ShouldBe(before.RecipeName);
    }

    /// <summary>A deleted recipe that was eaten instead keeps its name on the meal, but can no longer be opened.</summary>
    [Fact]
    public async Task GET_Meals_WithDeletedRecipeEatenInstead_SaysItCannotBeOpened()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = FreshClient($"deleted-eaten-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var planned = await CreateRecipeAsync(client, $"Planned {Guid.NewGuid():N}");
        var eaten = await CreateRecipeAsync(client, $"Eaten {Guid.NewGuid():N}");
        // In the past: a recipe in use today or later cannot be deleted.
        var mealId = await CreateMealAsync(client, slotId, planned, daysFromToday: -2);
        (await client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override",
            new OverrideMealEntryRequest(eaten, []), ct)).EnsureSuccessStatusCode();

        var before = (await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct))!.Single();
        (await client.DeleteAsync($"/api/v1/recipes/{eaten}", ct)).EnsureSuccessStatusCode();
        var after = (await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct))!.Single();

        before.ActualRecipe.ShouldNotBeNull().Available.ShouldBeTrue();
        after.RecipeAvailable.ShouldBeTrue();
        after.ActualRecipe.ShouldBe(before.ActualRecipe with { Available = false });
    }

    /// <summary><c>PATCH</c> reset clears override and status.</summary>
    [Fact]
    public async Task PATCH_Reset_ClearsOverrideAndStatus()
    {
        var client = FreshClient($"reset-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Recipe {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, recipeId);

        var altRecipe = await CreateRecipeAsync(client, $"Alt {Guid.NewGuid():N}");
        await client.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(altRecipe, []), cancellationToken: TestContext.Current.CancellationToken);

        var resp = await client.PatchAsync($"/api/v1/meals/{mealId}/reset", null, TestContext.Current.CancellationToken);
        resp.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var entries = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", cancellationToken: TestContext.Current.CancellationToken);
        var entry = entries!.Single(e => e.Id == mealId);
        entry.Status.ShouldBe("Planned");
        entry.ActualRecipe.ShouldBeNull();
        entry.ActualProducts.ShouldBeEmpty();
    }

    /// <summary><c>POST</c> bulk complete only transitions planned entries.</summary>
    [Fact]
    public async Task POST_BulkComplete_OnlyTransitionsPlannedEntries()
    {
        var client = FreshClient($"bulk-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipeId = await CreateRecipeAsync(client, $"Recipe {Guid.NewGuid():N}");

        var planned = await CreateMealAsync(client, slotId, recipeId);
        var doneMeal = await CreateMealAsync(client, slotId, recipeId);
        var modifiedMeal = await CreateMealAsync(client, slotId, recipeId);

        await client.PatchAsync($"/api/v1/meals/{doneMeal}/complete", null, TestContext.Current.CancellationToken);
        await client.PatchAsJsonAsync($"/api/v1/meals/{modifiedMeal}/override", new OverrideMealEntryRequest(recipeId, []), cancellationToken: TestContext.Current.CancellationToken);

        var resp = await client.PostAsJsonAsync("/api/v1/meals/bulk-complete", new BulkCompleteMealsRequest(Today), cancellationToken: TestContext.Current.CancellationToken);
        resp.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await resp.Content.ReadFromJsonAsync<BulkCompleteMealsResponse>(cancellationToken: TestContext.Current.CancellationToken);
        body!.Completed.ShouldBe(1);

        var entries = await client.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", cancellationToken: TestContext.Current.CancellationToken);
        entries.ShouldNotBeNull();
        entries.Single(e => e.Id == planned).Status.ShouldBe("Done");
        entries.Single(e => e.Id == modifiedMeal).Status.ShouldBe("Modified");
    }

    /// <summary>With future date: <c>POST</c> bulk complete allowed to tolerate timezone skew.</summary>
    [Fact]
    public async Task POST_BulkComplete_WithFutureDate_AllowedToTolerateTimezoneSkew()
    {
        // The user's local "today" can be UTC-tomorrow when the server's clock has
        // not yet rolled past midnight. The validator accepts any date and returns
        // Completed = 0 when no Planned entries match.
        var client = FreshClient($"bulk-{Guid.NewGuid():N}");

        var resp = await client.PostAsJsonAsync("/api/v1/meals/bulk-complete", new BulkCompleteMealsRequest(Today.AddDays(1)), cancellationToken: TestContext.Current.CancellationToken);

        resp.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await resp.Content.ReadFromJsonAsync<BulkCompleteMealsResponse>(cancellationToken: TestContext.Current.CancellationToken);
        body!.Completed.ShouldBe(0);
    }

    /// <summary><c>GET</c> nutrition summary counts eaten (Done or Modified) meals only.</summary>
    [Fact]
    public async Task GET_NutritionSummary_CountsOnlyEatenMeals()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = FreshClient($"eaten-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var recipe = await CreateRecipeAsync(client, $"Eaten {Guid.NewGuid():N}");

        // 80 kcal and 4 g of protein per serving.
        await CreateMealAsync(client, slotId, recipe, servings: 4m);
        var done = await CreateMealAsync(client, slotId, recipe, servings: 1m);
        var modified = await CreateMealAsync(client, slotId, recipe, servings: 2m);
        await CreateMealAsync(client, slotId, recipe, daysFromToday: 1);

        (await client.PatchAsync($"/api/v1/meals/{done}/complete", null, ct)).EnsureSuccessStatusCode();
        (await client.PatchAsJsonAsync($"/api/v1/meals/{modified}/override", new OverrideMealEntryRequest(recipe, []), ct))
            .EnsureSuccessStatusCode();

        var summary = await client.GetFromJsonAsync<List<DailyNutritionDto>>(
            $"/api/v1/meals/nutrition-summary?from={Today:yyyy-MM-dd}&to={Today.AddDays(1):yyyy-MM-dd}", ct);

        var day = summary.ShouldHaveSingleItem();
        day.Date.ShouldBe(Today);
        day.Calories.ShouldBe(240m);
        day.Protein.ShouldBe(12m);
    }

    /// <summary><c>GET</c> nutrition summary uses actual macros for modified entries.</summary>
    [Fact]
    public async Task GET_NutritionSummary_UsesActualMacrosForModifiedEntries()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = FreshClient($"nutrition-{Guid.NewGuid():N}");
        var slotId = await EnsureBreakfastSlotAsync(client);
        var plannedRecipe = await CreateRecipeAsync(client, $"Planned {Guid.NewGuid():N}");
        var altRecipe = await CreateRecipeAsync(client, $"Alt {Guid.NewGuid():N}", grams: 150m);
        var product = await CreateProductAsync(client, $"Extra {Guid.NewGuid():N}");
        var mealId = await CreateMealAsync(client, slotId, plannedRecipe);

        // Ate another recipe (150 kcal, the planned one has 80) plus 50 g of a 200 kcal/100 g product.
        (await client.PatchAsJsonAsync(
            $"/api/v1/meals/{mealId}/override",
            new OverrideMealEntryRequest(altRecipe, [new ActualProductRequest(product, 50m, "g")]),
            ct)).EnsureSuccessStatusCode();

        var summary = await client.GetFromJsonAsync<List<DailyNutritionDto>>(
            $"/api/v1/meals/nutrition-summary?from={Today:yyyy-MM-dd}&to={Today:yyyy-MM-dd}", ct);

        summary.ShouldHaveSingleItem().Calories.ShouldBe(250m);
    }
}
