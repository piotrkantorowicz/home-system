namespace DietPlanner.IntegrationTests.Api;

using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetNutritionSummary;
using DietPlanner.Application.Queries.GetWeeklySummary;
using DietPlanner.Application.Workers;
using DietPlanner.Infrastructure.Persistence;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

/// <summary>Eaten meals keep the figures they had when they were eaten; planned meals follow the products and recipes.</summary>
public sealed class EatenMealFiguresTests : IClassFixture<DatabaseFixture>, IAsyncLifetime
{
    private static readonly DateOnly Day = TestClock.Today;

    private readonly DatabaseFixture _db;
    private readonly string _subject = $"eaten-{Guid.NewGuid():N}";
    private readonly HttpClient _client;
    private Guid _slotId;
    private Guid _productId;
    private Guid _recipeId;

    /// <summary>Creates the test class instance for one test, with its own user.</summary>
    /// <param name="db">The database container of this class.</param>
    public EatenMealFiguresTests(DatabaseFixture db)
    {
        _db = db;
        _client = db.ClientFor(_subject);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Seeds a product (100 kcal per 100 g) and a recipe of three servings with 200 g of it: 66.7 kcal a serving.</summary>
    public async ValueTask InitializeAsync()
    {
        (await _client.PutAsJsonAsync("/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Lunch", "12:00")]), Ct)).EnsureSuccessStatusCode();
        _slotId = (await _client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct))!.Slots[0].Id;
        _productId = await PostAsync("/api/v1/products",
            new CreateProductRequest("Rice", 100m, 5m, 10m, 2m, 1m, "g", null, null));
        _recipeId = await PostAsync("/api/v1/recipes",
            new CreateRecipeRequest("Bowl", null, null, 3, null, [new RecipeIngredientRequest(_productId, 200m, "g")]));
    }

    /// <inheritdoc />
    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    /// <summary>Editing the product and the recipe leaves every read of the eaten meals alone and changes the planned one.</summary>
    [Fact]
    public async Task ProductAndRecipeEdit_LeaveEatenMealsAndChangePlannedOnes()
    {
        var bulk = await PlanAsync(Day);
        (await _client.PostAsJsonAsync("/api/v1/meals/bulk-complete", new BulkCompleteMealsRequest(Day), Ct)).EnsureSuccessStatusCode();
        var done = await PlanAsync(Day);
        await CompleteAsync(done);
        var modified = await PlanAsync(Day);
        await OverrideAsync(modified, _recipeId, 50m);
        var planned = await PlanAsync(Day);
        var before = await ReadAsync();

        await EditProductAsync(calories: 300m);
        (await _client.PutAsJsonAsync($"/api/v1/recipes/{_recipeId}",
            new UpdateRecipeRequest("Bowl", null, null, 1, null, [new RecipeIngredientRequest(_productId, 400m, "g")]), Ct)).EnsureSuccessStatusCode();
        var after = await ReadAsync();

        before.Meals[bulk].Calories.ShouldBe(66.7m);
        before.Meals[modified].Calories.ShouldBe(116.7m);
        foreach (var id in new[] { bulk, done, modified })
            Figures(after.Meals[id]).ShouldBe(Figures(before.Meals[id]));
        before.Summary.Calories.ShouldBe(250m);
        after.Summary.ShouldBe(before.Summary);
        before.Weekly.TotalKcal.ShouldBe(250);
        after.Weekly.ShouldBe(before.Weekly);
        after.Stats.TotalKcal.ShouldBe(250);
        before.Meals[planned].Calories.ShouldBe(66.7m);
        after.Meals[planned].Calories.ShouldBe(1200m);
    }

    /// <summary>Completing an eaten meal again keeps the figures of the first time.</summary>
    [Fact]
    public async Task Complete_WhenAlreadyDone_KeepsFirstFigures()
    {
        var id = await PlanAsync(Day);
        await CompleteAsync(id);
        await EditProductAsync(calories: 300m);

        await CompleteAsync(id);

        (await ReadAsync()).Meals[id].Calories.ShouldBe(66.7m);
    }

    /// <summary>Back to planned drops the kept figures: the meal follows the product, and is eaten again with its values.</summary>
    [Fact]
    public async Task Reset_ReturnsToCurrentFigures()
    {
        var id = await PlanAsync(Day);
        await CompleteAsync(id);
        await EditProductAsync(calories: 300m);

        (await _client.PatchAsync($"/api/v1/meals/{id}/reset", null, Ct)).EnsureSuccessStatusCode();
        var planned = (await ReadAsync()).Meals[id].Calories;
        await CompleteAsync(id);
        await EditProductAsync(calories: 500m);

        planned.ShouldBe(200m);
        (await ReadAsync()).Meals[id].Calories.ShouldBe(200m);
    }

    /// <summary>New servings on an eaten meal scale the kept figures instead of taking the current product values.</summary>
    [Fact]
    public async Task Update_ServingsOfEatenMeal_ScalesKeptFigures()
    {
        var id = await PlanAsync(Day);
        await CompleteAsync(id);
        await EditProductAsync(calories: 300m);

        await UpdateAsync(id, _recipeId, servings: 3m);

        var meal = (await ReadAsync()).Meals[id];
        (meal.Calories, meal.Protein, meal.Carbs, meal.Fat, meal.Fiber).ShouldBe((200m, 10m, 20m, 4m, 2m));
    }

    /// <summary>Servings with more decimals than are stored: sending the same edit again changes nothing.</summary>
    [Fact]
    public async Task Update_SameServingsTwice_KeepsFigures()
    {
        var id = await PlanAsync(Day);
        await CompleteAsync(id);

        await UpdateAsync(id, _recipeId, servings: 0.125m);
        var first = (await ReadAsync()).Meals[id];
        await UpdateAsync(id, _recipeId, servings: 0.125m);
        var second = (await ReadAsync()).Meals[id];

        (first.Servings, first.Calories).ShouldBe((0.13m, 8.7m));
        Figures(second).ShouldBe(Figures(first));
    }

    /// <summary>An override counts its amounts as stored; the same one again keeps the figures after a product edit.</summary>
    [Fact]
    public async Task Override_SameContentTwice_KeepsFigures()
    {
        var id = await PlanAsync(Day);
        await OverrideAsync(id, null, 12.3456m);
        var first = (await ReadAsync()).Meals[id];
        await EditProductAsync(calories: 300m);

        await OverrideAsync(id, null, 12.3456m);

        var second = (await ReadAsync()).Meals[id];
        first.ActualProducts.ShouldHaveSingleItem().Amount.ShouldBe(12.346m);
        first.Calories.ShouldBe(12.3m);
        Figures(second).ShouldBe(Figures(first));
    }

    /// <summary>Another recipe on an eaten meal takes that recipe's figures of today and keeps those.</summary>
    [Fact]
    public async Task Update_RecipeOfEatenMeal_KeepsFiguresOfNewRecipe()
    {
        var id = await PlanAsync(Day);
        await CompleteAsync(id);
        var other = await PostAsync("/api/v1/recipes",
            new CreateRecipeRequest("Big bowl", null, null, 1, null, [new RecipeIngredientRequest(_productId, 500m, "g")]));

        await UpdateAsync(id, other, servings: 1m);
        await EditProductAsync(calories: 300m);

        (await ReadAsync()).Meals[id].Calories.ShouldBe(500m);
    }

    /// <summary>New servings on an override of a recipe and products count for the recipe only.</summary>
    [Fact]
    public async Task Update_ServingsOfOverriddenMeal_ChangesRecipePartOnly()
    {
        var id = await PlanAsync(Day);
        await OverrideAsync(id, _recipeId, 50m);

        await UpdateAsync(id, _recipeId, servings: 3m);
        await EditProductAsync(calories: 300m);

        (await ReadAsync()).Meals[id].Calories.ShouldBe(250m);
    }

    /// <summary>New servings on such a meal count with what was eaten, not with the recipe and product as they are now.</summary>
    [Fact]
    public async Task Update_ServingsOfMixAfterEdits_ScalesKeptRecipePart()
    {
        var (id, omelette) = await EatOmeletteWithCheeseAsync();
        await ChangeOmeletteAndCheeseAsync(omelette);

        await UpdateAsync(id, _recipeId, servings: 2m);

        (await ReadAsync()).Meals[id].Calories.ShouldBe(900m);
    }

    /// <summary>A meal kept before the products part was stored is calculated again from today's recipe and products.</summary>
    [Fact]
    public async Task Update_ServingsOfMixWithoutStoredPart_CalculatesAgain()
    {
        var (id, omelette) = await EatOmeletteWithCheeseAsync();
        await using (var db = new DietPlannerDbContext(
            new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(_db.ConnectionString).Options))
        {
            await db.Database.ExecuteSqlAsync($"""
                UPDATE meal_entries SET eaten_products_calories = NULL, eaten_products_protein = NULL,
                    eaten_products_carbs = NULL, eaten_products_fat = NULL, eaten_products_fiber = NULL
                WHERE id = {id}
                """, Ct);
        }

        await ChangeOmeletteAndCheeseAsync(omelette);
        var before = (await ReadAsync()).Meals[id].Calories;

        await UpdateAsync(id, _recipeId, servings: 2m);

        // 2 servings of 100 g and 50 g, now at 300 kcal per 100 g.
        before.ShouldBe(500m);
        (await ReadAsync()).Meals[id].Calories.ShouldBe(750m);
    }

    /// <summary>A meal replaced by a recipe, by products or by both still says what was planned.</summary>
    [Fact]
    public async Task Override_KeepsPlannedCalories()
    {
        var other = await PostAsync("/api/v1/recipes",
            new CreateRecipeRequest("Big bowl", null, null, 1, null, [new RecipeIngredientRequest(_productId, 500m, "g")]));
        var recipeOnly = await PlanAsync(Day);
        (await _client.PatchAsJsonAsync($"/api/v1/meals/{recipeOnly}/override",
            new OverrideMealEntryRequest(other, []), Ct)).EnsureSuccessStatusCode();
        var productsOnly = await PlanAsync(Day);
        await OverrideAsync(productsOnly, null, 50m);
        var both = await PlanAsync(Day);
        await OverrideAsync(both, other, 50m);

        var meals = (await ReadAsync()).Meals;

        (meals[recipeOnly].Calories, meals[recipeOnly].PlannedCalories).ShouldBe((500m, 66.7m));
        (meals[productsOnly].Calories, meals[productsOnly].PlannedCalories).ShouldBe((50m, 66.7m));
        (meals[both].Calories, meals[both].PlannedCalories).ShouldBe((550m, 66.7m));
    }

    /// <summary>Eaten as planned: the planned figure is the kept one, whatever the product says now.</summary>
    [Fact]
    public async Task PlannedCalories_WhenNotModified_EqualsCalories()
    {
        var done = await PlanAsync(Day);
        await CompleteAsync(done);
        var planned = await PlanAsync(Day);
        await EditProductAsync(calories: 300m);

        var meals = (await ReadAsync()).Meals;

        (meals[done].Calories, meals[done].PlannedCalories).ShouldBe((66.7m, 66.7m));
        (meals[planned].Calories, meals[planned].PlannedCalories).ShouldBe((200m, 200m));
    }

    private static (decimal, decimal, decimal, decimal, decimal) Figures(MealEntryDto m)
        => (m.Calories, m.Protein, m.Carbs, m.Fat, m.Fiber);

    private async Task<(Dictionary<Guid, MealEntryDto> Meals, DailyNutritionDto Summary, WeeklySummaryDto Weekly, WeeklyStats Stats)> ReadAsync()
    {
        var range = $"from={Day:yyyy-MM-dd}&to={Day:yyyy-MM-dd}";
        var meals = await _client.GetFromJsonAsync<List<MealEntryDto>>($"/api/v1/meals?{range}", Ct);
        var summary = await _client.GetFromJsonAsync<List<DailyNutritionDto>>($"/api/v1/meals/nutrition-summary?{range}", Ct);
        var weekly = await _client.GetFromJsonAsync<WeeklySummaryDto>(
            $"/api/v1/weekly-summary?weekStart={Day.AddDays(-6):yyyy-MM-dd}&weekEnd={Day:yyyy-MM-dd}", Ct);
        // TestHostTracker disposes the host when the test ends.
        await using var scope = new DietPlannerWebApplicationFactory(_db.ConnectionString).Services.CreateAsyncScope();
        var stats = await scope.ServiceProvider.GetRequiredService<IWeeklySummaryCandidateQueries>()
            .GetStatsAsync(TestAuthHandler.PersonIdFor(_subject), Day.AddDays(-6), Day, Ct);

        return (meals!.ToDictionary(m => m.Id), summary!.SingleOrDefault()!, weekly!, stats);
    }

    // One serving of omelette (400 kcal) and 50 g of cheese (100 kcal).
    private async Task<(Guid MealId, Guid RecipeId)> EatOmeletteWithCheeseAsync()
    {
        await EditProductAsync(calories: 200m);
        var omelette = await PostAsync("/api/v1/recipes",
            new CreateRecipeRequest("Omelette", null, null, 1, null, [new RecipeIngredientRequest(_productId, 200m, "g")]));
        var id = await PlanAsync(Day);
        await OverrideAsync(id, omelette, 50m);
        return (id, omelette);
    }

    private async Task ChangeOmeletteAndCheeseAsync(Guid omelette)
    {
        await EditProductAsync(calories: 300m);
        (await _client.PutAsJsonAsync($"/api/v1/recipes/{omelette}",
            new UpdateRecipeRequest("Omelette", null, null, 1, null, [new RecipeIngredientRequest(_productId, 100m, "g")]), Ct)).EnsureSuccessStatusCode();
    }

    private Task<Guid> PlanAsync(DateOnly date)
        => PostAsync("/api/v1/meals", new CreateMealEntryRequest(date, _slotId, _recipeId, 1m, null, null, 0));

    private async Task CompleteAsync(Guid id)
        => (await _client.PatchAsync($"/api/v1/meals/{id}/complete", null, Ct)).EnsureSuccessStatusCode();

    private async Task OverrideAsync(Guid id, Guid? recipeId, decimal grams)
        => (await _client.PatchAsJsonAsync($"/api/v1/meals/{id}/override",
            new OverrideMealEntryRequest(recipeId, [new ActualProductRequest(_productId, grams, "g")]), Ct)).EnsureSuccessStatusCode();

    private async Task UpdateAsync(Guid id, Guid recipeId, decimal servings)
        => (await _client.PutAsJsonAsync($"/api/v1/meals/{id}",
            new UpdateMealEntryRequest(Day, _slotId, recipeId, servings, null, null, 0), Ct)).EnsureSuccessStatusCode();

    private async Task EditProductAsync(decimal calories)
        => (await _client.PutAsJsonAsync($"/api/v1/products/{_productId}",
            new UpdateProductRequest("Rice", calories, 50m, 50m, 50m, 50m, "g", null, null), Ct)).EnsureSuccessStatusCode();

    private async Task<Guid> PostAsync<T>(string url, T body)
    {
        var response = await _client.PostAsJsonAsync(url, body, Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }
}
