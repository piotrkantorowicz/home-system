namespace DietPlanner.IntegrationTests.Api;

using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.SearchProducts;
using DietPlanner.Application.Queries.SearchRecipes;
using DietPlanner.IntegrationTests.Infrastructure;
using global::Household.Infrastructure;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;
using Shared.Abstractions.Core.Pagination;

/// <summary>
/// #230 — recipes and products carry a visibility: <c>Private</c> (creator only), <c>Household</c>
/// (the creator's household, default) or <c>Public</c> (everyone). The creator always edits;
/// an Owner/Adult of the creator's household also edits a non-private item.
/// </summary>
public sealed class HouseholdLibraryVisibilityTests : IClassFixture<HouseholdShoppingListFixture>
{
    private readonly HouseholdShoppingListFixture _fx;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fx">The shared fixture.</param>
    public HouseholdLibraryVisibilityTests(HouseholdShoppingListFixture fx) => _fx = fx;

    /// <summary>A recipe / product created without a visibility is stored as <c>Household</c>.</summary>
    [Fact]
    public async Task POST_WithoutVisibility_StoresHousehold()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, null);
        var recipeId = await CreateRecipeAsync(hh.Owner, productId, null);

        var product = await GetAsync<ProductDto>(hh.Owner, $"/api/v1/products/{productId}");
        var recipe = await GetAsync<RecipeDto>(hh.Owner, $"/api/v1/recipes/{recipeId}");

        product.Visibility.ShouldBe("Household");
        recipe.Visibility.ShouldBe("Household");
    }

    /// <summary>A private item is invisible to another member of the same household (search and get-by-id).</summary>
    [Fact]
    public async Task Private_IsInvisibleToHousemate()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Private");
        var recipeId = await CreateRecipeAsync(hh.Owner, productId, "Private");

        (await hh.Adult.GetAsync($"/api/v1/recipes/{recipeId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await hh.Adult.GetAsync($"/api/v1/products/{productId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await SearchRecipesAsync(hh.Adult)).ShouldNotContain(r => r.Id == recipeId);
        (await SearchProductsAsync(hh.Adult)).ShouldNotContain(p => p.Id == productId);
    }

    /// <summary>A household item is visible to members and invisible to a user from another household.</summary>
    [Fact]
    public async Task Household_IsVisibleToMembersOnly()
    {
        var hh = await SetUpAsync();
        var recipeId = await CreateRecipeAsync(hh.Owner, await CreateProductAsync(hh.Owner, null), "Household");

        (await SearchRecipesAsync(hh.Child)).ShouldContain(r => r.Id == recipeId);
        (await hh.Outsider.GetAsync($"/api/v1/recipes/{recipeId}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await SearchRecipesAsync(hh.Outsider)).ShouldNotContain(r => r.Id == recipeId);
    }

    /// <summary>A public item is visible to another household, which still cannot edit it.</summary>
    [Fact]
    public async Task Public_IsVisibleButReadOnlyToOutsider()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Public");

        var product = await GetAsync<ProductDto>(hh.Outsider, $"/api/v1/products/{productId}");
        var update = await hh.Outsider.PutAsJsonAsync($"/api/v1/products/{productId}",
            new UpdateProductRequest("Hijacked", 1m, 1m, 1m, 1m, 1m, "g", null, null), Ct);

        product.CanEdit.ShouldBeFalse();
        update.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>An Adult edits and deletes another member's household item; a Child gets 403.</summary>
    [Fact]
    public async Task HouseholdItem_AdultEdits_ChildForbidden()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, null);
        var recipeId = await CreateRecipeAsync(hh.Owner, productId, null);
        var body = new UpdateRecipeRequest($"renamed-{Guid.NewGuid():N}", null, null, 2, null,
            [new RecipeIngredientRequest(productId, 50m, "g")]);

        var childUpdate = await hh.Child.PutAsJsonAsync($"/api/v1/recipes/{recipeId}", body, Ct);
        var childDelete = await hh.Child.DeleteAsync($"/api/v1/recipes/{recipeId}", Ct);
        var adultUpdate = await hh.Adult.PutAsJsonAsync($"/api/v1/recipes/{recipeId}", body, Ct);
        var adultDelete = await hh.Adult.DeleteAsync($"/api/v1/recipes/{recipeId}", Ct);

        childUpdate.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        childDelete.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        adultUpdate.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        adultDelete.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>A recipe a housemate has planned for today is refused with the date; past plans do not hold it.</summary>
    [Fact]
    public async Task DELETE_Recipe_RefusedOnlyWhilePlannedTodayOrLater()
    {
        var hh = await SetUpAsync();
        var recipeId = await CreateRecipeAsync(hh.Owner, await CreateProductAsync(hh.Owner, null), null);
        var slotId = await PutScheduleAsync(hh.Adult);
        await PlanAsync(hh.Adult, slotId, recipeId, TestClock.Today.AddDays(-3));
        var mealId = await PlanAsync(hh.Adult, slotId, recipeId, TestClock.Today);

        var refused = await hh.Owner.DeleteAsync($"/api/v1/recipes/{recipeId}", Ct);
        var problem = await refused.Content.ReadFromJsonAsync<HttpValidationProblemDetails>(Ct);
        (await hh.Adult.DeleteAsync($"/api/v1/meals/{mealId}", Ct)).EnsureSuccessStatusCode();
        var allowed = await hh.Owner.DeleteAsync($"/api/v1/recipes/{recipeId}", Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        problem.ShouldNotBeNull().Errors["dates"].ShouldBe([TestClock.Today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)]);
        allowed.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>Another household's use of a public item blocks the delete without naming its recipe or dates.</summary>
    [Fact]
    public async Task DELETE_PublicItemUsedElsewhere_RefusedWithoutDetails()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Public");
        var recipeId = await CreateRecipeAsync(hh.Owner, await CreateProductAsync(hh.Owner, null), "Public");
        var theirs = await CreateRecipeAsync(hh.Outsider, productId, "Private");
        var theirName = (await GetAsync<RecipeDto>(hh.Outsider, $"/api/v1/recipes/{theirs}")).Name;
        await PlanAsync(hh.Outsider, await PutScheduleAsync(hh.Outsider), recipeId, TestClock.Today.AddDays(2));

        var product = await hh.Owner.DeleteAsync($"/api/v1/products/{productId}", Ct);
        var recipe = await hh.Owner.DeleteAsync($"/api/v1/recipes/{recipeId}", Ct);
        var productBody = await product.Content.ReadAsStringAsync(Ct);
        var recipeBody = await recipe.Content.ReadAsStringAsync(Ct);
        // Once their recipe is deleted it no longer holds the product.
        (await hh.Outsider.DeleteAsync($"/api/v1/recipes/{theirs}", Ct)).EnsureSuccessStatusCode();
        var released = await hh.Owner.DeleteAsync($"/api/v1/products/{productId}", Ct);

        product.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        productBody.ShouldNotContain(theirName);
        productBody.ShouldContain("other uses: 1");
        recipe.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        recipeBody.ShouldNotContain(TestClock.Today.AddDays(2).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));
        recipeBody.ShouldContain("other uses: 1");
        released.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>A Guest only reads the library: creating a product is 403.</summary>
    [Fact]
    public async Task POST_Product_AsGuest_Returns403()
    {
        var hh = await SetUpAsync();

        var response = await hh.Guest.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"lib-prod-{Guid.NewGuid():N}", 1m, 1m, 1m, 1m, 1m, "g", null, null), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>A housemate's private recipe / product cannot be referenced by id: planning a meal or a recipe with it is 404.</summary>
    [Fact]
    public async Task POST_ReferencingHousematesPrivateItem_Returns404()
    {
        var hh = await SetUpAsync();
        var secretProduct = await CreateProductAsync(hh.Owner, "Private");
        var secretRecipe = await CreateRecipeAsync(hh.Owner, await CreateProductAsync(hh.Owner, null), "Private");
        var slotId = await PutScheduleAsync(hh.Adult);

        var meal = await hh.Adult.PostAsJsonAsync("/api/v1/meals",
            new CreateMealEntryRequest(TestClock.Today, slotId, secretRecipe, 1m, null, null, 0, null), Ct);
        var recipe = await hh.Adult.PostAsJsonAsync("/api/v1/recipes",
            new CreateRecipeRequest($"lib-recipe-{Guid.NewGuid():N}", null, null, 1, null,
                [new RecipeIngredientRequest(secretProduct, 100m, "g")]), Ct);

        meal.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        recipe.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>Only the creator changes visibility; an Adult trying to make a housemate's item private gets 403.</summary>
    [Fact]
    public async Task PUT_VisibilityChangeByNonCreator_Returns403()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, null);

        var response = await hh.Adult.PutAsJsonAsync($"/api/v1/products/{productId}",
            new UpdateProductRequest($"p-{Guid.NewGuid():N}", 1m, 1m, 1m, 1m, 1m, "g", null, null, "Private"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>Overriding a meal with a housemate's household recipe succeeds; with their private recipe it is 404.</summary>
    [Fact]
    public async Task PATCH_Override_WithHousematesRecipe_ByVisibility()
    {
        var hh = await SetUpAsync();
        var mealId = await PlanOwnMealAsync(hh.Adult);
        var productId = await CreateProductAsync(hh.Owner, null);
        var shared = await CreateRecipeAsync(hh.Owner, productId, "Household");
        var secret = await CreateRecipeAsync(hh.Owner, productId, "Private");

        var ok = await hh.Adult.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(shared, []), Ct);
        var hidden = await hh.Adult.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", new OverrideMealEntryRequest(secret, []), Ct);

        ok.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        hidden.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>A household recipe using a private product still shows that ingredient and counts its macros.</summary>
    [Fact]
    public async Task GET_HouseholdRecipeWithPrivateProduct_KeepsIngredientAndMacros()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Private");
        var recipeId = await CreateRecipeAsync(hh.Owner, productId, "Household");

        var recipe = await GetAsync<RecipeDto>(hh.Adult, $"/api/v1/recipes/{recipeId}");

        recipe.Ingredients.ShouldHaveSingleItem().ProductName.ShouldStartWith("lib-prod-");
        recipe.TotalNutrition.ShouldNotBeNull().Calories.ShouldBe(200m);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private DietPlannerWebApplicationFactory FactoryFor(string subject)
        => new(
            _fx.DietPlannerConnectionString,
            subject,
            new Dictionary<string, string?> { ["ConnectionStrings:Household"] = _fx.HouseholdConnectionString });

    private async Task<Home> SetUpAsync()
    {
        var tag = Guid.NewGuid().ToString("N");
        var ownerFactory = FactoryFor($"lib-owner-{tag}");
        await ownerFactory.Services.MigrateHouseholdDatabaseAsync(NullLogger.Instance, TestContext.Current.CancellationToken);

        var owner = await NewHouseholdAsync(ownerFactory.CreateClient());
        var householdId = (await owner.GetFromJsonAsync<IdBody>("/api/households/me", Ct))!.Id;

        async Task<HttpClient> JoinAsync(string role)
        {
            var client = FactoryFor($"lib-{role.ToLowerInvariant()}-{tag}").CreateClient();
            (await client.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
            var email = (await client.GetFromJsonAsync<IdBody>("/api/persons/me", Ct))!.Email;
            var add = await owner.PostAsJsonAsync($"/api/households/{householdId}/invitations",
                new { email, role }, Ct);
            add.EnsureSuccessStatusCode();
            var invitationId = (await add.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;
            (await client.PostAsync($"/api/households/invitations/{invitationId}/accept", null, Ct)).EnsureSuccessStatusCode();
            return client;
        }

        var adult = await JoinAsync("Adult");
        var child = await JoinAsync("Child");
        var guest = await JoinAsync("Guest");
        var outsider = await NewHouseholdAsync(FactoryFor($"lib-outsider-{tag}").CreateClient());
        return new Home(owner, adult, child, guest, outsider);
    }

    private static async Task<HttpClient> NewHouseholdAsync(HttpClient client)
    {
        (await client.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        (await client.PostAsJsonAsync("/api/households", new { name = "Library Home" }, Ct)).EnsureSuccessStatusCode();
        return client;
    }

    private static async Task<Guid> CreateProductAsync(HttpClient client, string? visibility)
    {
        var response = await client.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"lib-prod-{Guid.NewGuid():N}", 100m, 5m, 10m, 2m, 1m, "g", null, null, visibility), Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private static async Task<Guid> CreateRecipeAsync(HttpClient client, Guid productId, string? visibility)
    {
        var response = await client.PostAsJsonAsync("/api/v1/recipes",
            new CreateRecipeRequest($"lib-recipe-{Guid.NewGuid():N}", null, null, 1, null,
                [new RecipeIngredientRequest(productId, 200m, "g")], visibility), Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private static async Task<Guid> PutScheduleAsync(HttpClient client)
    {
        (await client.PutAsJsonAsync("/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Lunch", "12:00")]), Ct)).EnsureSuccessStatusCode();
        var schedule = await client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct);
        return schedule!.Slots[0].Id;
    }

    private static async Task<Guid> PlanAsync(HttpClient client, Guid slotId, Guid recipeId, DateOnly date)
    {
        var response = await client.PostAsJsonAsync("/api/v1/meals",
            new CreateMealEntryRequest(date, slotId, recipeId, 1m, null, null, 0, null), Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private static async Task<Guid> PlanOwnMealAsync(HttpClient client)
    {
        var slotId = await PutScheduleAsync(client);
        var recipeId = await CreateRecipeAsync(client, await CreateProductAsync(client, null), null);
        var response = await client.PostAsJsonAsync("/api/v1/meals",
            new CreateMealEntryRequest(TestClock.Today, slotId, recipeId, 1m, null, null, 0, null), Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private static async Task<T> GetAsync<T>(HttpClient client, string url)
    {
        var response = await client.GetAsync(url, Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<T>(Ct))!;
    }

    private static async Task<IReadOnlyList<RecipeDto>> SearchRecipesAsync(HttpClient client)
        => (await GetAsync<PagedList<RecipeDto>>(client, "/api/v1/recipes?search=lib-recipe-&pageSize=100")).Items;

    private static async Task<IReadOnlyList<ProductDto>> SearchProductsAsync(HttpClient client)
        => (await GetAsync<PagedList<ProductDto>>(client, "/api/v1/products?search=lib-prod-&pageSize=100")).Items;

    private sealed record Home(HttpClient Owner, HttpClient Adult, HttpClient Child, HttpClient Guest, HttpClient Outsider);

    private sealed record IdBody(Guid Id, string? Email = null);

    private sealed record InvitationBody(Guid InvitationId);
}
