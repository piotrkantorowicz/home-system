namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetShoppingList;
using DietPlanner.IntegrationTests.Infrastructure;

/// <summary>#488 — shopping-list check-offs are shared by the household, keyed by range + product + unit, and idempotent.</summary>
public sealed class ShoppingChecksTests : IClassFixture<HouseholdShoppingListFixture>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly HouseholdShoppingListFixture _fx;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fx">The shared fixture.</param>
    public ShoppingChecksTests(HouseholdShoppingListFixture fx) => _fx = fx;


    private async Task<(HttpClient Owner, HttpClient Member, HttpClient Guest)> HouseholdAsync()
    {
        var owner = _fx.ClientFor($"chk-owner-{Guid.NewGuid():N}");
        (await owner.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        (await owner.PostAsJsonAsync("/api/households", new { name = "Checks" }, Ct)).EnsureSuccessStatusCode();
        var householdId = (await owner.GetFromJsonAsync<IdBody>("/api/households/me", Ct))!.Id;

        var member = await JoinAsync(owner, householdId, "Adult");
        var guest = await JoinAsync(owner, householdId, "Guest");
        return (owner, member, guest);
    }

    private async Task<HttpClient> JoinAsync(HttpClient owner, Guid householdId, string role)
    {
        var client = _fx.ClientFor($"chk-{role}-{Guid.NewGuid():N}");
        (await client.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        var email = (await client.GetFromJsonAsync<IdBody>("/api/persons/me", Ct))!.Email;
        var add = await owner.PostAsJsonAsync($"/api/households/{householdId}/invitations", new { email, role }, Ct);
        add.EnsureSuccessStatusCode();
        var invitation = (await add.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;
        (await client.PostAsync($"/api/households/invitations/{invitation}/accept", null, Ct)).EnsureSuccessStatusCode();
        return client;
    }

    /// <summary>Plans one meal per (unit, amount) line, all of one new product, and returns the product id.</summary>
    private static Task<Guid> PlanAsync(HttpClient client, DateOnly date, params (string Unit, decimal Amount)[] lines)
        => PlanAsync(client, date, null, lines);

    private static async Task<Guid> PlanAsync(HttpClient client, DateOnly date, decimal? density, params (string Unit, decimal Amount)[] lines)
    {
        (await client.PutAsJsonAsync("/api/v1/meal-schedule", new UpdateMealScheduleRequest([new MealSlotRequest(null, "Breakfast", "07:00")]), Ct))
            .EnsureSuccessStatusCode();
        var slotId = (await client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct))!.Slots[0].Id;
        var product = await client.PostAsJsonAsync("/api/v1/products", new CreateProductRequest($"chk-{Guid.NewGuid():N}", 100m, 5m, 10m, 2m, 1m, "g", density, null), Ct);
        product.EnsureSuccessStatusCode();
        var productId = Guid.Parse((await product.Content.ReadAsStringAsync(Ct)).Trim('"'));

        foreach (var (unit, amount) in lines)
            await MealAsync(client, date, await RecipeAsync(client, productId, unit, amount), slotId);

        return productId;
    }

    private static async Task<Guid> RecipeAsync(HttpClient client, Guid productId, string unit, decimal amount)
    {
        var recipe = await client.PostAsJsonAsync("/api/v1/recipes", new CreateRecipeRequest(
            $"chk-r-{Guid.NewGuid():N}", null, null, 1, 5, [new RecipeIngredientRequest(productId, amount, unit)]), Ct);
        recipe.EnsureSuccessStatusCode();
        return Guid.Parse((await recipe.Content.ReadAsStringAsync(Ct)).Trim('"'));
    }

    private static async Task<Guid> MealAsync(HttpClient client, DateOnly date, Guid recipeId, Guid? slotId = null)
    {
        slotId ??= (await client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct))!.Slots[0].Id;
        var meal = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(date, slotId.Value, recipeId, 1m, null, null, 0), Ct);
        meal.EnsureSuccessStatusCode();
        return Guid.Parse((await meal.Content.ReadAsStringAsync(Ct)).Trim('"'));
    }

    private static string Range(DateOnly from, DateOnly to) => $"From={from:yyyy-MM-dd}&To={to:yyyy-MM-dd}";

    private static async Task<List<ShoppingListItemDto>> ListAsync(HttpClient client, DateOnly from, DateOnly to)
        => (await client.GetFromJsonAsync<List<ShoppingListItemDto>>($"/api/v1/meals/shopping-list?{Range(from, to)}", Ct))!;

    private static Task<HttpResponseMessage> TickAsync(HttpClient client, DateOnly from, DateOnly to, Guid product, string unit, bool isChecked, decimal? amount = null, decimal? eaten = null)
        => client.PutAsJsonAsync("/api/v1/meals/shopping-list/checks", new SetShoppingCheckRequest(from, to, product, unit, isChecked, amount, eaten), Ct);

    /// <summary>A member's tick is visible to the owner; repeating is a no-op; unticking clears it for both.</summary>
    [Fact]
    public async Task Check_IsSharedAndIdempotent()
    {
        var (owner, member, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, ("g", 100m));

        (await TickAsync(member, day, day, product, "g", true)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await TickAsync(member, day, day, product, "g", true)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ListAsync(owner, day, day)).Single().IsChecked.ShouldBeTrue();
        (await ListAsync(member, day, day)).Single().IsChecked.ShouldBeTrue();

        (await TickAsync(owner, day, day, product, "g", false)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await TickAsync(owner, day, day, product, "g", false)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ListAsync(member, day, day)).Single().IsChecked.ShouldBeFalse();
    }

    /// <summary>The same product in two units checks independently, and a tick belongs to its exact range.</summary>
    [Fact]
    public async Task Check_IsPerUnitAndPerRange()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, ("g", 100m), ("ml", 50m));

        await TickAsync(owner, day, day, product, "g", true);

        var items = await ListAsync(owner, day, day);
        items.Single(i => i.Unit == "g").IsChecked.ShouldBeTrue();
        items.Single(i => i.Unit == "ml").IsChecked.ShouldBeFalse();
        (await ListAsync(owner, day, day.AddDays(1))).ShouldAllBe(i => !i.IsChecked);
    }

    /// <summary>Clearing a range unticks every row of that range only.</summary>
    [Fact]
    public async Task Clear_UntickEveryRowOfOneRange()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, ("g", 100m), ("ml", 50m));
        await TickAsync(owner, day, day, product, "g", true);
        await TickAsync(owner, day, day, product, "ml", true);
        await TickAsync(owner, day, day.AddDays(1), product, "g", true);

        var clear = await owner.DeleteAsync($"/api/v1/meals/shopping-list/checks?{Range(day, day)}", Ct);

        clear.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ListAsync(owner, day, day)).ShouldAllBe(i => !i.IsChecked);
        (await ListAsync(owner, day, day.AddDays(1))).Single(i => i.Unit == "g").IsChecked.ShouldBeTrue();
    }

    /// <summary>Another household never sees or changes the household's ticks; a Guest cannot tick.</summary>
    [Fact]
    public async Task Check_IsIsolatedFromOutsiders_AndGuestsCannotWrite()
    {
        var (owner, _, guest) = await HouseholdAsync();
        var (outsider, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, ("g", 100m));
        await TickAsync(owner, day, day, product, "g", true);

        (await TickAsync(guest, day, day, product, "g", false)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await owner.DeleteAsync($"/api/v1/meals/shopping-list/checks?{Range(day, day)}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await TickAsync(owner, day, day, product, "g", true);

        await TickAsync(outsider, day, day, product, "g", false);
        var cleared = await outsider.DeleteAsync($"/api/v1/meals/shopping-list/checks?{Range(day, day)}", Ct);
        cleared.StatusCode.ShouldBe(HttpStatusCode.NoContent, await cleared.Content.ReadAsStringAsync(Ct));
        (await ListAsync(owner, day, day)).Single().IsChecked.ShouldBeTrue();
    }

    /// <summary>Many members ticking the same row at once all succeed and leave one check.</summary>
    [Fact]
    public async Task Check_ConcurrentTicksAllSucceed()
    {
        var (owner, member, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, ("g", 100m));

        var responses = await Task.WhenAll(Enumerable.Range(0, 8).Select(i => TickAsync(i % 2 == 0 ? owner : member, day, day, product, "g", true)));

        responses.ShouldAllBe(r => r.StatusCode == HttpStatusCode.NoContent);
        (await ListAsync(owner, day, day)).Single().IsChecked.ShouldBeTrue();
    }

    /// <summary>A tick covers the amount bought: more planned later returns the row, less keeps it bought (#958).</summary>
    [Fact]
    public async Task Check_IsDroppedWhenMoreIsNeeded()
    {
        var (owner, member, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, ("g", 100m));
        await TickAsync(owner, day, day, product, "g", true, 100m);

        var recipeId = await RecipeAsync(owner, product, "g", 50m);
        var mealId = await MealAsync(owner, day, recipeId);

        var item = (await ListAsync(member, day, day)).Single();
        item.IsChecked.ShouldBeFalse();
        item.TotalAmount.ShouldBe(150m);
        item.CheckedAmount.ShouldBe(100m);

        // Both tick at once, one from a stale screen: the larger amount stays.
        await TickAsync(member, day, day, product, "g", true, 150m);
        await TickAsync(owner, day, day, product, "g", true, 100m);
        (await ListAsync(owner, day, day)).Single().IsChecked.ShouldBeTrue();

        (await owner.DeleteAsync($"/api/v1/meals/{mealId}", Ct)).EnsureSuccessStatusCode();
        (await ListAsync(owner, day, day)).Single().IsChecked.ShouldBeTrue();
        await MealAsync(owner, day, recipeId);
        (await ListAsync(owner, day, day)).Single().IsChecked.ShouldBeTrue();

        (await TickAsync(owner, day, day, product, "g", true, 0m)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>A tick without an amount covers any amount, also on a partly bought row.</summary>
    [Fact]
    public async Task Check_WithoutAmount_CoversAPartlyBoughtRow()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, ("g", 100m));
        await TickAsync(owner, day, day, product, "g", true, 100m);
        await MealAsync(owner, day, await RecipeAsync(owner, product, "g", 50m));

        await TickAsync(owner, day, day, product, "g", true);

        var item = (await ListAsync(owner, day, day)).Single();
        item.IsChecked.ShouldBeTrue();
        item.CheckedAmount.ShouldBeNull();
    }

    /// <summary>With the density known, a product planned in g and ml is one row, and its tick outlives a meal in the other unit.</summary>
    [Fact]
    public async Task List_WhenUnitsConvert_SumsOneRowAndKeepsItsTick()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, 1.03m, ("g", 100m));
        await TickAsync(owner, day, day, product, "g", true, 100m);

        await MealAsync(owner, day, await RecipeAsync(owner, product, "ml", 200m));

        var item = (await ListAsync(owner, day, day)).ShouldHaveSingleItem();
        (item.TotalAmount, item.Unit, item.CheckedAmount, item.IsChecked).ShouldBe((306m, "g", 100m, false));
    }

    /// <summary>An amount too small for two decimals still gives a row that can be ticked.</summary>
    [Fact]
    public async Task List_WithATinyAmount_NeverShowsZero()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, 0.01m, ("ml", 0.1m));

        var item = (await ListAsync(owner, day, day)).ShouldHaveSingleItem();

        item.TotalAmount.ShouldBe(0.01m);
        (await TickAsync(owner, day, day, product, item.Unit, true, item.TotalAmount)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>A meal marked eaten is no longer on the list; what is still planned stays.</summary>
    [Fact]
    public async Task List_WhenAMealIsEaten_LeavesItOut()
    {
        var (owner, member, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var product = await PlanAsync(owner, day, ("g", 100m));
        var eaten = await MealAsync(owner, day, await RecipeAsync(owner, product, "g", 50m));

        (await owner.PatchAsync($"/api/v1/meals/{eaten}/complete", null, Ct)).EnsureSuccessStatusCode();

        (await ListAsync(member, day, day)).ShouldHaveSingleItem().TotalAmount.ShouldBe(100m);
    }

    /// <summary>Eating a bought meal uses up its part of the tick: what is still to buy for another meal stays open (#958).</summary>
    [Fact]
    public async Task Check_WhenABoughtMealIsEaten_KeepsTheRestToBuy()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var (product, bought) = await PlanOneAsync(owner, day, 100m);
        await TickAsync(owner, day, day, product, "g", true, 100m);
        await MealAsync(owner, day, await RecipeAsync(owner, product, "g", 50m));

        await EatAsync(owner, bought);

        var open = (await ListAsync(owner, day, day)).ShouldHaveSingleItem();
        (open.TotalAmount, open.CheckedAmount, open.IsChecked).ShouldBe((50m, null, false));

        await TickAsync(owner, day, day, product, "g", true, 50m);
        (await ListAsync(owner, day, day)).ShouldHaveSingleItem().IsChecked.ShouldBeTrue();

        (await owner.PatchAsync($"/api/v1/meals/{bought}/reset", null, Ct)).EnsureSuccessStatusCode();
        var reset = (await ListAsync(owner, day, day)).ShouldHaveSingleItem();
        (reset.TotalAmount, reset.CheckedAmount, reset.IsChecked).ShouldBe((150m, 150m, true));
    }

    /// <summary>A meal planned after the bought one was eaten is still to buy.</summary>
    [Fact]
    public async Task Check_WhenAMealIsPlannedAfterTheBoughtOneWasEaten_IsToBuy()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var (product, bought) = await PlanOneAsync(owner, day, 500m);
        await TickAsync(owner, day, day, product, "g", true, 500m);
        await EatAsync(owner, bought);

        await MealAsync(owner, day, await RecipeAsync(owner, product, "g", 400m));

        var item = (await ListAsync(owner, day, day)).ShouldHaveSingleItem();
        (item.TotalAmount, item.CheckedAmount, item.IsChecked).ShouldBe((400m, null, false));
    }

    /// <summary>A meal eaten before the tick was never part of it, so the tick holds and covers only what was ticked.</summary>
    [Fact]
    public async Task Check_WhenAMealWasEatenBeforeTheTick_CoversWhatWasTicked()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var (product, eaten) = await PlanOneAsync(owner, day, 100m);
        await EatAsync(owner, eaten);
        await MealAsync(owner, day, await RecipeAsync(owner, product, "g", 50m));

        await TickAsync(owner, day, day, product, "g", true, 50m);

        var item = (await ListAsync(owner, day, day)).ShouldHaveSingleItem();
        (item.TotalAmount, item.CheckedAmount, item.IsChecked).ShouldBe((50m, 50m, true));
    }

    /// <summary>A tick kept offline and sent after one of its meals was eaten covers that meal, and nothing planned since.</summary>
    [Fact]
    public async Task Check_WhenSentAfterAMealWasEaten_CoversOnlyWhatWasBought()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var (product, eaten) = await PlanOneAsync(owner, day, 100m);
        var recipe = await RecipeAsync(owner, product, "g", 50m);
        await MealAsync(owner, day, recipe);
        await EatAsync(owner, eaten);

        await TickAsync(owner, day, day, product, "g", true, 150m);
        (await ListAsync(owner, day, day)).ShouldHaveSingleItem().IsChecked.ShouldBeTrue();
        await MealAsync(owner, day, recipe);

        var item = (await ListAsync(owner, day, day)).ShouldHaveSingleItem();
        (item.TotalAmount, item.CheckedAmount, item.IsChecked).ShouldBe((100m, 50m, false));
    }

    /// <summary>A tick made before its meal was eaten, and sent after another was planned, covers only its own meal.</summary>
    [Theory]
    [InlineData(100, 50)]
    [InlineData(50, 60)]
    [InlineData(100, 100)]
    public async Task Check_WhenSentAfterItsMealWasEatenAndAnotherPlanned_LeavesTheOtherToBuy(int ticked, int plannedSince)
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;
        var (product, eaten) = await PlanOneAsync(owner, day, ticked);
        var seen = (await ListAsync(owner, day, day)).ShouldHaveSingleItem();
        await MealAsync(owner, day, await RecipeAsync(owner, product, "g", plannedSince));
        await EatAsync(owner, eaten);

        await TickAsync(owner, day, day, product, "g", true, seen.TotalAmount, seen.EatenAmount ?? 0m);

        var item = (await ListAsync(owner, day, day)).ShouldHaveSingleItem();
        (item.TotalAmount, item.CheckedAmount, item.IsChecked, item.EatenAmount).ShouldBe((plannedSince, null, false, ticked));
    }

    private static async Task<(Guid ProductId, Guid MealId)> PlanOneAsync(HttpClient client, DateOnly date, decimal grams)
    {
        var product = await PlanAsync(client, date);
        return (product, await MealAsync(client, date, await RecipeAsync(client, product, "g", grams)));
    }

    private static async Task EatAsync(HttpClient client, Guid mealId)
        => (await client.PatchAsync($"/api/v1/meals/{mealId}/complete", null, Ct)).EnsureSuccessStatusCode();

    /// <summary>A blank unit or an inverted range is a validation error.</summary>
    [Fact]
    public async Task Check_RejectsInvalidInput()
    {
        var (owner, _, _) = await HouseholdAsync();
        var day = TestClock.Today;

        (await TickAsync(owner, day, day, Guid.NewGuid(), " ", true)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await TickAsync(owner, day.AddDays(1), day, Guid.NewGuid(), "g", true)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await TickAsync(owner, day, day, Guid.NewGuid(), "g", true, 1m, -1m)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    private sealed record IdBody(Guid Id, string? Email = null);
    private sealed record InvitationBody(Guid InvitationId);
}
