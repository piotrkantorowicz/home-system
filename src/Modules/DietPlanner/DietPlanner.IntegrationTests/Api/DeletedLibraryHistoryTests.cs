namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetNutritionSummary;
using DietPlanner.Application.Queries.GetShoppingList;
using DietPlanner.IntegrationTests.Infrastructure;

/// <summary>Deleting a recipe and its product must not change what a past day says.</summary>
[Collection(DatabaseCollectionDefinition.Name)]
public sealed class DeletedLibraryHistoryTests : IDisposable
{
    private readonly DietPlannerWebApplicationFactory _factory;

    /// <summary>Creates the test class instance for one test, with its own user.</summary>
    /// <param name="db">The shared database container fixture.</param>
    public DeletedLibraryHistoryTests(DatabaseFixture db)
        => _factory = new DietPlannerWebApplicationFactory(db.ConnectionString, $"history-{Guid.NewGuid():N}");

    /// <inheritdoc />
    public void Dispose() => _factory.Dispose();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>The day, its nutrition and its shopping list keep names and figures after both deletes.</summary>
    [Fact]
    public async Task PastMeal_AfterRecipeAndProductAreDeleted_ReadsTheSame()
    {
        var client = _factory.CreateClient();
        var productId = await PostAsync(client, "/api/v1/products",
            new CreateProductRequest("History Oats", 400m, 10m, 60m, 7m, 9m, "g", null, null));
        var recipeId = await PostAsync(client, "/api/v1/recipes",
            new CreateRecipeRequest("History Porridge", null, null, 1, null, [new RecipeIngredientRequest(productId, 50m, "g")]));
        (await client.PutAsJsonAsync("/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Lunch", "12:00")]), Ct)).EnsureSuccessStatusCode();
        var slotId = (await client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct))!.Slots[0].Id;
        var mealId = await PostAsync(client, "/api/v1/meals",
            new CreateMealEntryRequest(TestClock.Today, slotId, recipeId, 2m, null, null, 0, null));
        // The nutrition summary counts eaten meals only, the shopping list the others.
        await PostAsync(client, "/api/v1/meals",
            new CreateMealEntryRequest(TestClock.Today.AddDays(1), slotId, recipeId, 2m, null, null, 0, null));
        (await client.PatchAsync($"/api/v1/meals/{mealId}/complete", null, Ct)).EnsureSuccessStatusCode();
        _factory.Clock.Advance(TimeSpan.FromDays(2));
        var range = $"from={TestClock.Today:yyyy-MM-dd}&to={TestClock.Today:yyyy-MM-dd}";
        var uneaten = $"from={TestClock.Today:yyyy-MM-dd}&to={TestClock.Today.AddDays(1):yyyy-MM-dd}";

        (await client.DeleteAsync($"/api/v1/recipes/{recipeId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await client.DeleteAsync($"/api/v1/products/{productId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var meal = (await client.GetFromJsonAsync<IReadOnlyList<MealEntryDto>>($"/api/v1/meals?{range}", Ct))!.ShouldHaveSingleItem();
        var day = (await client.GetFromJsonAsync<IReadOnlyList<DailyNutritionDto>>($"/api/v1/meals/nutrition-summary?{range}", Ct))!.ShouldHaveSingleItem();
        var item = (await client.GetFromJsonAsync<IReadOnlyList<ShoppingListItemDto>>($"/api/v1/meals/shopping-list?{uneaten}", Ct))!.ShouldHaveSingleItem();

        meal.RecipeName.ShouldBe("History Porridge");
        day.Calories.ShouldBe(400m);
        day.Protein.ShouldBe(10m);
        (item.ProductName, item.TotalAmount).ShouldBe(("History Oats", 100m));
    }

    private static async Task<Guid> PostAsync<T>(HttpClient client, string url, T body)
    {
        var response = await client.PostAsJsonAsync(url, body, Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }
}
