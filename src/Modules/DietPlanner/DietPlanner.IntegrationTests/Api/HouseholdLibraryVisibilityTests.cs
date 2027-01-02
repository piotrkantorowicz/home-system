namespace DietPlanner.IntegrationTests.Api;

using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Commands.PreviewImport;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetShoppingList;
using DietPlanner.Application.Queries.SearchProducts;
using DietPlanner.Application.Queries.SearchRecipes;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;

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

    /// <summary>A recipe others can see cannot be created with a private product; a private recipe can.</summary>
    [Theory]
    [InlineData("Household", HttpStatusCode.BadRequest)]
    [InlineData("Public", HttpStatusCode.BadRequest)]
    [InlineData("Private", HttpStatusCode.Created)]
    public async Task POST_Recipe_WithPrivateProduct_OnlyWhenPrivate(string visibility, HttpStatusCode expected)
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Private");

        var response = await hh.Owner.PostAsJsonAsync("/api/v1/recipes", RecipeOf(productId, visibility), Ct);

        response.StatusCode.ShouldBe(expected);
        if (expected == HttpStatusCode.BadRequest)
            (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("Visibility");
    }

    /// <summary>A private recipe with a private product cannot be shared until the product is shared.</summary>
    [Fact]
    public async Task PUT_Recipe_SharingWithPrivateProduct_IsRefusedUntilProductIsShared()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Private");
        var recipeId = await CreateRecipeAsync(hh.Owner, productId, "Private");

        var refused = await hh.Owner.PutAsJsonAsync($"/api/v1/recipes/{recipeId}", UpdateOf(productId, "Household"), Ct);
        (await SetProductVisibilityAsync(hh.Owner, productId, "Household")).EnsureSuccessStatusCode();
        var allowed = await hh.Owner.PutAsJsonAsync($"/api/v1/recipes/{recipeId}", UpdateOf(productId, "Household"), Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        allowed.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>The refusal names the caller's own private products, but only counts those of somebody else.</summary>
    [Fact]
    public async Task PUT_Recipe_SharingWithHousematesPrivateProduct_IsRefusedWithoutItsName()
    {
        var hh = await SetUpAsync();
        var theirs = await CreateProductAsync(hh.Owner, null);
        var own = await CreateProductAsync(hh.Adult, "Private");
        var recipeId = await CreateRecipeAsync(hh.Adult, theirs, "Private");
        (await SetProductVisibilityAsync(hh.Owner, theirs, "Private")).EnsureSuccessStatusCode();
        var theirName = (await GetAsync<ProductDto>(hh.Owner, $"/api/v1/products/{theirs}")).Name;
        var ownName = (await GetAsync<ProductDto>(hh.Adult, $"/api/v1/products/{own}")).Name;
        UpdateRecipeRequest update = UpdateOf(theirs, "Household");

        var refused = await hh.Adult.PutAsJsonAsync($"/api/v1/recipes/{recipeId}",
            update with { Ingredients = [.. update.Ingredients, new RecipeIngredientRequest(own, 50m, "g")] }, Ct);
        var body = await refused.Content.ReadAsStringAsync(Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        body.ShouldNotContain(theirName);
        body.ShouldContain(ownName);
        body.ShouldContain("1 product of someone else");
    }

    /// <summary>With only products of somebody else, the refusal counts them and does not advise to share them.</summary>
    [Fact]
    public async Task PUT_Recipe_SharingWithOnlyHousematesPrivateProducts_AdvisesToRemoveThem()
    {
        var hh = await SetUpAsync();
        var first = await CreateProductAsync(hh.Owner, null);
        var second = await CreateProductAsync(hh.Owner, null);
        UpdateRecipeRequest both = UpdateOf(first, "Private");
        both = both with { Ingredients = [.. both.Ingredients, new RecipeIngredientRequest(second, 50m, "g")] };
        var recipeId = await CreateRecipeAsync(hh.Adult, first, "Private");
        (await hh.Adult.PutAsJsonAsync($"/api/v1/recipes/{recipeId}", both, Ct)).EnsureSuccessStatusCode();
        (await SetProductVisibilityAsync(hh.Owner, first, "Private")).EnsureSuccessStatusCode();
        (await SetProductVisibilityAsync(hh.Owner, second, "Private")).EnsureSuccessStatusCode();

        var refused = await hh.Adult.PutAsJsonAsync($"/api/v1/recipes/{recipeId}", both with { Visibility = "Household" }, Ct);
        var body = await refused.Content.ReadAsStringAsync(Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        body.ShouldNotContain("lib-prod-");
        body.ShouldContain("2 products of someone else. Remove them or make the recipe private.");
    }

    /// <summary>A private product cannot be added to a recipe that is already shared.</summary>
    [Fact]
    public async Task PUT_SharedRecipe_AddingPrivateProduct_IsRefused()
    {
        var hh = await SetUpAsync();
        var recipeId = await CreateRecipeAsync(hh.Owner, await CreateProductAsync(hh.Owner, null), null);
        var privateId = await CreateProductAsync(hh.Owner, "Private");

        var update = await hh.Owner.PutAsJsonAsync($"/api/v1/recipes/{recipeId}", UpdateOf(privateId, null), Ct);

        update.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>When a used product goes private, only its creator still sees its name, and an adult can still edit the recipe.</summary>
    [Fact]
    public async Task SharedRecipe_WhenProductGoesPrivate_HidesItsNameFromOthers()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, null);
        var recipeId = await CreateRecipeAsync(hh.Owner, productId, null);
        (await SetProductVisibilityAsync(hh.Owner, productId, "Private")).EnsureSuccessStatusCode();

        var forOwner = await GetAsync<RecipeDto>(hh.Owner, $"/api/v1/recipes/{recipeId}");
        var forAdult = await GetAsync<RecipeDto>(hh.Adult, $"/api/v1/recipes/{recipeId}");
        var listed = (await SearchRecipesAsync(hh.Adult)).Single(r => r.Id == recipeId);
        var edit = await hh.Adult.PutAsJsonAsync($"/api/v1/recipes/{recipeId}", UpdateOf(productId, null), Ct);

        forOwner.Ingredients.Single().ProductName.ShouldStartWith("lib-prod-");
        forAdult.Ingredients.Single().ProductName.ShouldBe("Private product");
        listed.Ingredients.Single().ProductName.ShouldBe("Private product");
        edit.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>The shopping list names a housemate's private product, because somebody has to buy it, but not an outsider's.</summary>
    [Fact]
    public async Task ShoppingList_WhenProductGoesPrivate_HidesItsNameOutsideTheHousehold()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Public");
        foreach (var client in new[] { hh.Adult, hh.Outsider })
            await PlanAsync(client, await PutScheduleAsync(client), await CreateRecipeAsync(client, productId, "Private"), TestClock.Today);
        (await SetProductVisibilityAsync(hh.Owner, productId, "Private")).EnsureSuccessStatusCode();
        var name = (await GetAsync<ProductDto>(hh.Owner, $"/api/v1/products/{productId}")).Name;

        var forHousehold = await ShoppingItemAsync(hh.Adult, productId);
        var forOutsider = await ShoppingItemAsync(hh.Outsider, productId);

        forHousehold.ProductName.ShouldBe(name);
        forHousehold.Hidden.ShouldBeFalse();
        forOutsider.ProductName.ShouldBe("Private product");
        forOutsider.Hidden.ShouldBeTrue();
        forOutsider.TotalAmount.ShouldBe(forHousehold.TotalAmount);
    }

    /// <summary>A recipe that went private stays on its household's list, and leaves the list of an outsider who planned it.</summary>
    [Fact]
    public async Task ShoppingList_WhenRecipeGoesPrivate_KeepsItsIngredientsOnlyForTheHousehold()
    {
        var hh = await SetUpAsync();
        var fromRecipe = await CreateProductAsync(hh.Owner, "Public");
        var other = await CreateProductAsync(hh.Owner, "Public");
        var recipeId = await CreateRecipeAsync(hh.Owner, fromRecipe, "Public");
        foreach (var client in new[] { hh.Adult, hh.Outsider })
        {
            var slotId = await PutScheduleAsync(client);
            await PlanAsync(client, slotId, recipeId, TestClock.Today);
            await PlanAsync(client, slotId, await CreateRecipeAsync(client, other, "Private"), TestClock.Today);
        }

        var before = await ShoppingListAsync(hh.Outsider);
        (await hh.Owner.PutAsJsonAsync($"/api/v1/recipes/{recipeId}", UpdateOf(fromRecipe, "Private"), Ct)).EnsureSuccessStatusCode();

        before.Select(i => i.ProductId).ShouldBe([fromRecipe, other], ignoreOrder: true);
        (await ShoppingListAsync(hh.Outsider)).Select(i => i.ProductId).ShouldBe([other]);
        (await ShoppingListAsync(hh.Adult)).Select(i => i.ProductId).ShouldBe([fromRecipe, other], ignoreOrder: true);
    }

    /// <summary>Rows with the same shown name keep one order, whatever the order of the ingredients.</summary>
    [Fact]
    public async Task ShoppingList_WithSeveralHiddenNames_IsOrderedByProduct()
    {
        var hh = await SetUpAsync();
        Guid[] products = [await CreateProductAsync(hh.Owner, "Public"), await CreateProductAsync(hh.Owner, "Public"), await CreateProductAsync(hh.Owner, "Public")];
        var slotId = await PutScheduleAsync(hh.Outsider);
        foreach (var productId in products.OrderDescending())
            await PlanAsync(hh.Outsider, slotId, await CreateRecipeAsync(hh.Outsider, productId, "Private"), TestClock.Today);
        foreach (var productId in products)
            (await SetProductVisibilityAsync(hh.Owner, productId, "Private")).EnsureSuccessStatusCode();

        var items = await ShoppingListAsync(hh.Outsider);

        items.ShouldAllBe(i => i.ProductName == "Private product");
        items.Select(i => i.ProductId).ShouldBe(products.Order());
    }

    private static Task<List<ShoppingListItemDto>> ShoppingListAsync(HttpClient client)
        => GetAsync<List<ShoppingListItemDto>>(
            client, $"/api/v1/meals/shopping-list?From={TestClock.Today:yyyy-MM-dd}&To={TestClock.Today:yyyy-MM-dd}");

    private static async Task<ShoppingListItemDto> ShoppingItemAsync(HttpClient client, Guid productId)
        => (await ShoppingListAsync(client)).Single(i => i.ProductId == productId);

    /// <summary>An imported recipe that uses the caller's private product is created private.</summary>
    [Fact]
    public async Task POST_Import_WithPrivateProduct_CreatesPrivateRecipe()
    {
        var hh = await SetUpAsync();
        var product = await GetAsync<ProductDto>(hh.Owner, $"/api/v1/products/{await CreateProductAsync(hh.Owner, "Private")}");
        var shared = await GetAsync<ProductDto>(hh.Owner, $"/api/v1/products/{await CreateProductAsync(hh.Owner, null)}");
        var (secret, open) = ($"lib-recipe-{Guid.NewGuid():N}", $"lib-recipe-{Guid.NewGuid():N}");

        var response = await hh.Owner.PostAsJsonAsync("/api/v1/meals/import", new ImportDto(
            [],
            [new ImportRecipeDto(secret, null, null, 1, null, [new ImportIngredientDto(product.Name, 80m, "g")]),
             new ImportRecipeDto(open, null, null, 1, null, [new ImportIngredientDto(shared.Name, 80m, "g")])],
            []), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var mine = await SearchRecipesAsync(hh.Owner);
        mine.Single(r => r.Name == secret).Visibility.ShouldBe("Private");
        mine.Single(r => r.Name == open).Visibility.ShouldBe("Household");
    }

    private static CreateRecipeRequest RecipeOf(Guid productId, string visibility)
        => new($"lib-recipe-{Guid.NewGuid():N}", null, null, 1, null, [new RecipeIngredientRequest(productId, 200m, "g")], visibility);

    private static UpdateRecipeRequest UpdateOf(Guid productId, string? visibility)
        => new($"lib-recipe-{Guid.NewGuid():N}", null, null, 1, null, [new RecipeIngredientRequest(productId, 200m, "g")], visibility);

    private static Task<HttpResponseMessage> SetProductVisibilityAsync(HttpClient client, Guid productId, string visibility)
        => client.PutAsJsonAsync($"/api/v1/products/{productId}",
            new UpdateProductRequest($"lib-prod-{Guid.NewGuid():N}", 100m, 5m, 10m, 2m, 1m, "g", null, null, visibility), Ct);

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

    /// <summary>Another household's use of a public item does not block the delete, and their recipe and planned meal read the same afterwards.</summary>
    [Fact]
    public async Task DELETE_PublicItemUsedElsewhere_SucceedsAndTheirsStayTheSame()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Public");
        var recipeId = await CreateRecipeAsync(hh.Owner, await CreateProductAsync(hh.Owner, "Public"), "Public");
        var theirs = await CreateRecipeAsync(hh.Outsider, productId, "Private");
        await PlanAsync(hh.Outsider, await PutScheduleAsync(hh.Outsider), recipeId, TestClock.Today.AddDays(2));
        string[] urls = [$"/api/v1/recipes/{theirs}", "/api/v1/meals"];
        var before = await ReadAllAsync(hh.Outsider, urls);

        var product = await hh.Owner.DeleteAsync($"/api/v1/products/{productId}", Ct);
        var recipe = await hh.Owner.DeleteAsync($"/api/v1/recipes/{recipeId}", Ct);

        product.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        recipe.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var after = await ReadAllAsync(hh.Outsider, urls);
        after[0].ShouldBe(before[0]);
        // The meal only says that its recipe is gone, as it cannot be planned again; the rest stays.
        after[1].ShouldContain("\"recipeDeleted\":true");
        after[1].ShouldContain("\"recipeAvailable\":false");
        after[1]
            .Replace("\"recipeDeleted\":true", "\"recipeDeleted\":false", StringComparison.Ordinal)
            .Replace("\"recipeAvailable\":false", "\"recipeAvailable\":true", StringComparison.Ordinal)
            .ShouldBe(before[1]);
    }

    /// <summary>A former member's recipe does not block the product, and keeps its ingredient and figures after the delete.</summary>
    [Fact]
    public async Task DELETE_ProductUsedByFormerMember_SucceedsAndTheirRecipeStaysTheSame()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Public", protein: 20m);
        var theirs = await CreateRecipeAsync(hh.Adult, productId, "Household");
        var whileMember = await hh.Owner.DeleteAsync($"/api/v1/products/{productId}", Ct);
        await LeaveAsync(hh.Adult);
        string[] urls = [$"/api/v1/recipes/{theirs}", "/api/v1/recipes?onlyMine=true", "/api/v1/recipes?onlyMine=true&onlyHighProtein=true"];
        var before = await ReadAllAsync(hh.Adult, urls);

        var afterLeaving = await hh.Owner.DeleteAsync($"/api/v1/products/{productId}", Ct);

        whileMember.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        before.ShouldAllBe(body => body.Contains("lib-prod-"));
        afterLeaving.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ReadAllAsync(hh.Adult, urls)).ShouldBe(before);
    }

    /// <summary>A housemate's private recipe still blocks the product; the refusal counts it without naming it.</summary>
    [Fact]
    public async Task DELETE_ProductInHousematesPrivateRecipe_RefusedWithoutItsName()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, null);
        var theirs = await CreateRecipeAsync(hh.Adult, productId, "Private");
        var theirName = (await GetAsync<RecipeDto>(hh.Adult, $"/api/v1/recipes/{theirs}")).Name;

        var refused = await hh.Owner.DeleteAsync($"/api/v1/products/{productId}", Ct);
        var body = await refused.Content.ReadAsStringAsync(Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        body.ShouldContain("other uses: 1");
        body.ShouldNotContain(theirName);
    }

    /// <summary>Without a household, the caller's own recipe still blocks its product.</summary>
    [Fact]
    public async Task DELETE_ProductWithoutHousehold_RefusedByOwnRecipe()
    {
        var hh = await SetUpAsync();
        await LeaveAsync(hh.Adult);
        var productId = await CreateProductAsync(hh.Adult, null);
        await CreateRecipeAsync(hh.Adult, productId, null);

        var response = await hh.Adult.DeleteAsync($"/api/v1/products/{productId}", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
    }

    /// <summary>Somebody who left their household deletes their own recipe, but nobody else's.</summary>
    [Fact]
    public async Task DELETE_RecipeWithoutHousehold_OwnOnly()
    {
        var hh = await SetUpAsync();
        var own = await CreateRecipeAsync(hh.Adult, await CreateProductAsync(hh.Adult, null), null);
        var foreign = await CreateRecipeAsync(hh.Owner, await CreateProductAsync(hh.Owner, "Public"), "Public");
        await LeaveAsync(hh.Adult);

        var deleted = await hh.Adult.DeleteAsync($"/api/v1/recipes/{own}", Ct);
        var refused = await hh.Adult.DeleteAsync($"/api/v1/recipes/{foreign}", Ct);

        deleted.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await hh.Adult.GetAsync($"/api/v1/recipes/{own}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        refused.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await hh.Owner.GetAsync($"/api/v1/recipes/{foreign}", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>An import that plans a former member's recipe lists its deleted product when the nutrition is unknown.</summary>
    [Fact]
    public async Task ImportPreview_RecipeWithDeletedProduct_ListsItsUnknownNutrition()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductWithoutNutritionAsync(hh.Owner, "Public");
        var recipeId = await CreateRecipeAsync(hh.Adult, productId, null);
        await LeaveAsync(hh.Adult);
        (await hh.Owner.DeleteAsync($"/api/v1/products/{productId}", Ct)).EnsureSuccessStatusCode();
        var recipe = await GetAsync<RecipeDto>(hh.Adult, $"/api/v1/recipes/{recipeId}");

        var preview = await PreviewPlanOfAsync(recipe.Name, recipe.CreatedByUserId);

        preview.ProductsWithUnknownNutrition.ShouldBe([recipe.Ingredients.Single().ProductName]);
        preview.ProductsWithUnknownNutrition.Single().ShouldStartWith("lib-prod-");
    }

    /// <summary>The import preview shows a housemate's private product under the same name as the recipe page.</summary>
    [Fact]
    public async Task ImportPreview_HousematesPrivateProduct_IsShownAsOnTheRecipePage()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductWithoutNutritionAsync(hh.Owner, "Household");
        var recipeId = await CreateRecipeAsync(hh.Adult, productId, null);
        (await hh.Owner.PutAsJsonAsync($"/api/v1/products/{productId}",
            new UpdateProductRequest($"lib-prod-{Guid.NewGuid():N}", null, null, null, null, null, "g", null, null, "Private"), Ct)).EnsureSuccessStatusCode();
        var recipe = await GetAsync<RecipeDto>(hh.Adult, $"/api/v1/recipes/{recipeId}");

        var preview = await PreviewPlanOfAsync(recipe.Name, recipe.CreatedByUserId);

        recipe.Ingredients.Single().ProductName.ShouldBe("Private product");
        preview.ProductsWithUnknownNutrition.ShouldBe(["Private product"]);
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

    /// <summary>
    /// A recorded recipe that its creator made private stays on the meal when the meal is changed, without its name.
    /// On a meal that does not have it, it is refused; the answer has its id but not its name.
    /// </summary>
    [Fact]
    public async Task PATCH_Override_WhenRecordedRecipeWentPrivate_KeepsItOnThatMealOnly()
    {
        var hh = await SetUpAsync();
        var ownProductId = await CreateProductAsync(hh.Adult, null);
        var ownRecipeId = await CreateRecipeAsync(hh.Adult, ownProductId, null);
        var slotId = await PutScheduleAsync(hh.Adult);
        var mealId = await PlanAsync(hh.Adult, slotId, ownRecipeId, TestClock.Today);
        var otherMealId = await PlanAsync(hh.Adult, slotId, ownRecipeId, TestClock.Today.AddDays(1));
        var productId = await CreateProductAsync(hh.Owner, null);
        var recipeId = await CreateRecipeAsync(hh.Owner, productId, "Household");
        var body = new OverrideMealEntryRequest(recipeId, []);
        (await hh.Adult.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override", body, Ct)).EnsureSuccessStatusCode();
        const string secretName = "Secret birthday cake";
        (await hh.Owner.PutAsJsonAsync($"/api/v1/recipes/{recipeId}",
            new UpdateRecipeRequest(secretName, null, null, 1, null, [new RecipeIngredientRequest(productId, 200m, "g")], "Private"), Ct))
            .EnsureSuccessStatusCode();

        var kept = await hh.Adult.PatchAsJsonAsync($"/api/v1/meals/{mealId}/override",
            new OverrideMealEntryRequest(recipeId, [new ActualProductRequest(ownProductId, 30m, "g")]), Ct);
        var refused = await hh.Adult.PatchAsJsonAsync($"/api/v1/meals/{otherMealId}/override", body, Ct);
        var diary = await hh.Adult.GetStringAsync("/api/v1/meals", Ct);

        kept.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var meal = JsonSerializer.Deserialize<IReadOnlyList<MealEntryDto>>(diary, JsonSerializerOptions.Web)!.Single(m => m.Id == mealId);
        meal.ActualRecipe.ShouldNotBeNull().ShouldSatisfyAllConditions(
            r => r.Id.ShouldBe(recipeId), r => r.Name.ShouldBe("Private recipe"), r => r.Hidden.ShouldBeTrue());
        meal.ActualProducts.ShouldHaveSingleItem().Amount.ShouldBe(30m);
        diary.ShouldNotContain(secretName);
        refused.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        var problem = await refused.Content.ReadAsStringAsync(Ct);
        problem.ShouldContain("diet_planner.recipe_unavailable");
        problem.ShouldContain(recipeId.ToString());
        problem.ShouldNotContain(secretName);
    }

    /// <summary>A household recipe whose product went private later keeps the ingredient line and its macros for others.</summary>
    [Fact]
    public async Task GET_HouseholdRecipeWithPrivateProduct_KeepsIngredientAndMacros()
    {
        var hh = await SetUpAsync();
        var productId = await CreateProductAsync(hh.Owner, "Household");
        var recipeId = await CreateRecipeAsync(hh.Owner, productId, "Household");
        (await SetProductVisibilityAsync(hh.Owner, productId, "Private")).EnsureSuccessStatusCode();

        var recipe = await GetAsync<RecipeDto>(hh.Adult, $"/api/v1/recipes/{recipeId}");

        recipe.Ingredients.ShouldHaveSingleItem().Amount.ShouldBe(200m);
        recipe.TotalNutrition.ShouldNotBeNull().Calories.ShouldBe(200m);
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;


    private async Task<Home> SetUpAsync()
    {
        var tag = Guid.NewGuid().ToString("N");

        var owner = await NewHouseholdAsync(_fx.ClientFor($"lib-owner-{tag}"));
        var householdId = (await owner.GetFromJsonAsync<IdBody>("/api/households/me", Ct))!.Id;

        async Task<HttpClient> JoinAsync(string role)
        {
            var client = _fx.ClientFor($"lib-{role.ToLowerInvariant()}-{tag}");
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
        var outsider = await NewHouseholdAsync(_fx.ClientFor($"lib-outsider-{tag}"));
        return new Home(owner, adult, child, guest, outsider);
    }

    /// <summary>Importing a plan follows the role: a Guest gets 403 and nothing is stored, a Child and an Adult may import.</summary>
    [Fact]
    public async Task POST_Import_FollowsTheHouseholdRole()
    {
        var hh = await SetUpAsync();

        var asGuest = await hh.Guest.PostAsJsonAsync("/api/v1/meals/import", ImportOf("guest"), Ct);
        var asChild = await hh.Child.PostAsJsonAsync("/api/v1/meals/import", ImportOf("child"), Ct);
        var asAdult = await hh.Adult.PostAsJsonAsync("/api/v1/meals/import", ImportOf("adult"), Ct);

        asGuest.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        asChild.StatusCode.ShouldBe(HttpStatusCode.Created);
        asAdult.StatusCode.ShouldBe(HttpStatusCode.Created);
        (await hh.Guest.GetStringAsync("/api/v1/products?search=import-guest", Ct)).ShouldNotContain("import-guest rice");
        (await hh.Guest.GetStringAsync("/api/v1/recipes?search=import-guest", Ct)).ShouldNotContain("import-guest bowl");
    }

    private static ImportDto ImportOf(string who)
        => new(
            [new ImportProductDto($"import-{who} rice", 130m, 2.7m, 28m, 0.3m, null, "g", null, null)],
            [new ImportRecipeDto($"import-{who} bowl", null, null, 1, null, [new ImportIngredientDto($"import-{who} rice", 80m, "g")])],
            [new ImportScheduleDto("2026-10-01", [new ImportMealDto("Lunch", $"import-{who} bowl", 1m, null)])]);

    private static async Task<HttpClient> NewHouseholdAsync(HttpClient client)
    {
        (await client.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        (await client.PostAsJsonAsync("/api/households", new { name = "Library Home" }, Ct)).EnsureSuccessStatusCode();
        return client;
    }

    private async Task<ImportPreviewDto> PreviewPlanOfAsync(string recipeName, string subject)
    {
        using var scope = _fx.Factory.Services.CreateScope();
        var import = new ImportDto([], [], [new ImportScheduleDto("2026-10-01", [new ImportMealDto("Lunch", recipeName, 1m, null)])]);
        return await scope.ServiceProvider.GetRequiredService<ICommandDispatcher>()
            .SendAsync<PreviewImportCommand, ImportPreviewDto>(new PreviewImportCommand(import, subject, Guid.NewGuid()), Ct);
    }

    private static async Task<Guid> CreateProductWithoutNutritionAsync(HttpClient client, string visibility)
    {
        var response = await client.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"lib-prod-{Guid.NewGuid():N}", null, null, null, null, null, "g", null, null, visibility), Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private static async Task LeaveAsync(HttpClient client)
    {
        var householdId = (await client.GetFromJsonAsync<IdBody>("/api/households/me", Ct))!.Id;
        (await client.PostAsync($"/api/households/{householdId}/leave", null, Ct)).EnsureSuccessStatusCode();
    }

    private static async Task<string[]> ReadAllAsync(HttpClient client, string[] urls)
    {
        var bodies = new List<string>();
        foreach (var url in urls)
        {
            var response = await client.GetAsync(url, Ct);
            var body = await response.Content.ReadAsStringAsync(Ct);
            response.StatusCode.ShouldBe(HttpStatusCode.OK, body);
            bodies.Add(body);
        }

        return [.. bodies];
    }

    private static async Task<Guid> CreateProductAsync(HttpClient client, string? visibility, decimal protein = 5m)
    {
        var response = await client.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"lib-prod-{Guid.NewGuid():N}", 100m, protein, 10m, 2m, 1m, "g", null, null, visibility), Ct);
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
