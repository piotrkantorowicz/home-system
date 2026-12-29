namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.IntegrationTests.Infrastructure;

/// <summary>
/// #229 — the meal plan is a shared household resource: members read each other's plan,
/// Owner/Adult plan for anyone (managed members included), Child for themselves, Guest for
/// no one; meal completion stays personal (self, or an adult for a managed member).
/// </summary>
public sealed class HouseholdMealPlanTests : IClassFixture<HouseholdShoppingListFixture>
{
    private static readonly DateOnly Today = TestClock.Today;

    private readonly HouseholdShoppingListFixture _fx;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fx">The shared fixture.</param>
    public HouseholdMealPlanTests(HouseholdShoppingListFixture fx) => _fx = fx;

    /// <summary><c>GET</c> meals for a member returns that member's entries with their name.</summary>
    [Fact]
    public async Task GET_Meals_ForHouseholdMember_ReturnsTheirEntries()
    {
        var hh = await SetUpHouseholdAsync();
        var slotId = await PutScheduleAsync(hh.Adult, null);
        await PlanAsync(hh.Adult, slotId, null, HttpStatusCode.Created);

        var meals = await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>(
            $"/api/v1/meals?personId={hh.AdultId}", TestContext.Current.CancellationToken);

        meals.ShouldNotBeNull().ShouldHaveSingleItem().PersonId.ShouldBe(hh.AdultId);
        meals[0].PersonName.ShouldNotBeNullOrWhiteSpace();
    }

    /// <summary><c>GET</c> meals / schedule for someone outside the household returns 403.</summary>
    [Fact]
    public async Task GET_MealsAndSchedule_ForNonMember_Returns403()
    {
        var hh = await SetUpHouseholdAsync();
        var outsider = Guid.CreateVersion7();

        var meals = await hh.Owner.GetAsync($"/api/v1/meals?personId={outsider}", TestContext.Current.CancellationToken);
        var schedule = await hh.Owner.GetAsync($"/api/v1/meal-schedule?personId={outsider}", TestContext.Current.CancellationToken);

        meals.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        schedule.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>An adult sets up a managed child's schedule and plans, updates and deletes their meal.</summary>
    [Fact]
    public async Task Adult_PlansForManagedChild_FullLifecycleSucceeds()
    {
        var hh = await SetUpHouseholdAsync();
        var kidSlot = await PutScheduleAsync(hh.Adult, hh.KidId);

        var entryId = await PlanAsync(hh.Adult, kidSlot, hh.KidId, HttpStatusCode.Created);
        var kidMeals = await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>(
            $"/api/v1/meals?personId={hh.KidId}", TestContext.Current.CancellationToken);
        kidMeals.ShouldNotBeNull().ShouldHaveSingleItem().Id.ShouldBe(entryId);

        var update = await hh.Adult.PutAsJsonAsync($"/api/v1/meals/{entryId}",
            new UpdateMealEntryRequest(Today, kidSlot, hh.RecipeId, 2m, "more", null, 0), TestContext.Current.CancellationToken);
        var complete = await hh.Adult.PatchAsync($"/api/v1/meals/{entryId}/complete", null, TestContext.Current.CancellationToken);
        var delete = await hh.Adult.DeleteAsync($"/api/v1/meals/{entryId}", TestContext.Current.CancellationToken);

        update.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        complete.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        delete.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>A child planning for someone else, and a guest planning at all, get 403.</summary>
    [Fact]
    public async Task ChildForOthers_AndGuest_Plan_Returns403()
    {
        var hh = await SetUpHouseholdAsync();
        var adultSlot = await PutScheduleAsync(hh.Adult, null);

        await PlanAsync(hh.Child, adultSlot, hh.AdultId, HttpStatusCode.Forbidden);
        await PlanAsync(hh.Guest, adultSlot, hh.AdultId, HttpStatusCode.Forbidden, hh.RecipeId);
        var guestSchedule = await hh.Guest.PutAsJsonAsync("/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Breakfast", "07:00")]), TestContext.Current.CancellationToken);

        guestSchedule.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>A child may plan for themselves.</summary>
    [Fact]
    public async Task Child_PlansForSelf_Returns201()
    {
        var hh = await SetUpHouseholdAsync();
        var childSlot = await PutScheduleAsync(hh.Child, null);

        await PlanAsync(hh.Child, childSlot, null, HttpStatusCode.Created);
    }

    /// <summary>Completion is personal: an adult cannot complete another adult's meal, nor change their schedule.</summary>
    [Fact]
    public async Task Adult_CompletingOtherAdultsMeal_Returns403()
    {
        var hh = await SetUpHouseholdAsync();
        var adultSlot = await PutScheduleAsync(hh.Adult, null);
        var entryId = await PlanAsync(hh.Owner, adultSlot, hh.AdultId, HttpStatusCode.Created);

        var complete = await hh.Owner.PatchAsync($"/api/v1/meals/{entryId}/complete", null, TestContext.Current.CancellationToken);
        var schedule = await hh.Owner.PutAsJsonAsync($"/api/v1/meal-schedule?personId={hh.AdultId}",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Lunch", "12:00")]), TestContext.Current.CancellationToken);

        complete.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        schedule.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>A slot from the planner's own schedule is rejected when planning for someone else.</summary>
    [Fact]
    public async Task POST_Meal_WithSlotOfAnotherPersonsSchedule_Returns404()
    {
        var hh = await SetUpHouseholdAsync();
        var ownerSlot = await PutScheduleAsync(hh.Owner, null);
        await PutScheduleAsync(hh.Adult, hh.KidId);

        await PlanAsync(hh.Owner, ownerSlot, hh.KidId, HttpStatusCode.NotFound);
    }

    /// <summary>A private recipe in the plan, planned or eaten instead, is named only for its creator; its figures stay.</summary>
    [Fact]
    public async Task GET_Meals_WithPrivateRecipe_NamesItOnlyForItsCreator()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var kidSlot = await PutScheduleAsync(hh.Owner, hh.KidId);
        var recipeId = await CreateRecipeAsync(hh.Owner, "Private");
        var entryId = await PlanAsync(hh.Owner, kidSlot, hh.KidId, HttpStatusCode.Created, recipeId);
        (await hh.Owner.PatchAsJsonAsync($"/api/v1/meals/{entryId}/override",
            new OverrideMealEntryRequest(recipeId, []), ct)).EnsureSuccessStatusCode();

        var url = $"/api/v1/meals?personId={hh.KidId}";
        var forCreator = (await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>(url, ct))!.Single();
        var forAdult = (await hh.Adult.GetFromJsonAsync<List<MealEntryDto>>(url, ct))!.Single();

        forCreator.RecipeName.ShouldStartWith("mp-recipe-");
        forCreator.RecipeHidden.ShouldBeFalse();
        forCreator.RecipeAvailable.ShouldBeTrue();
        forCreator.ActualRecipe!.Name.ShouldStartWith("mp-recipe-");
        forCreator.ActualRecipe.Hidden.ShouldBeFalse();
        forCreator.ActualRecipe.Available.ShouldBeTrue();
        forAdult.RecipeName.ShouldBe("Private recipe");
        forAdult.RecipeHidden.ShouldBeTrue();
        forAdult.RecipeAvailable.ShouldBeFalse();
        forAdult.ActualRecipe!.Name.ShouldBe("Private recipe");
        forAdult.ActualRecipe.Hidden.ShouldBeTrue();
        forAdult.ActualRecipe.Available.ShouldBeFalse();
        forAdult.Calories.ShouldBe(forCreator.Calories);
        forAdult.Calories.ShouldBeGreaterThan(0);
    }

    /// <summary>A household recipe can be planned again only while its creator is a member; the meal keeps its name.</summary>
    [Fact]
    public async Task GET_Meals_WithFormerMembersRecipe_SaysItCannotBePlannedAgain()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var slot = await PutScheduleAsync(hh.Owner, null);
        var recipeId = await CreateRecipeAsync(hh.Adult, "Household");
        await PlanAsync(hh.Owner, slot, null, HttpStatusCode.Created, recipeId);
        var householdId = (await hh.Adult.GetFromJsonAsync<IdBody>("/api/households/me", ct))!.Id;

        var whileMember = (await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct))!.Single();
        (await hh.Adult.PostAsync($"/api/households/{householdId}/leave", null, ct)).EnsureSuccessStatusCode();
        var afterLeaving = (await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct))!.Single();

        whileMember.RecipeAvailable.ShouldBeTrue();
        afterLeaving.ShouldSatisfyAllConditions(
            m => m.RecipeAvailable.ShouldBeFalse(),
            m => m.RecipeHidden.ShouldBeFalse(),
            m => m.RecipeDeleted.ShouldBeFalse(),
            m => m.RecipeName.ShouldBe(whileMember.RecipeName));
        await PlanAsync(hh.Owner, slot, null, HttpStatusCode.NotFound, recipeId);
    }

    /// <summary>A former member's recipe that was eaten instead keeps its name, but can no longer be opened.</summary>
    [Fact]
    public async Task GET_Meals_WithFormerMembersRecipeEatenInstead_SaysItCannotBeOpened()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var slot = await PutScheduleAsync(hh.Owner, null);
        var eaten = await CreateRecipeAsync(hh.Adult, "Household");
        var entryId = await PlanAsync(hh.Owner, slot, null, HttpStatusCode.Created);
        (await hh.Owner.PatchAsJsonAsync($"/api/v1/meals/{entryId}/override",
            new OverrideMealEntryRequest(eaten, []), ct)).EnsureSuccessStatusCode();
        var householdId = (await hh.Adult.GetFromJsonAsync<IdBody>("/api/households/me", ct))!.Id;

        var whileMember = (await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct))!.Single();
        (await hh.Adult.PostAsync($"/api/households/{householdId}/leave", null, ct)).EnsureSuccessStatusCode();
        var afterLeaving = (await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>("/api/v1/meals", ct))!.Single();

        whileMember.ActualRecipe.ShouldNotBeNull().Available.ShouldBeTrue();
        afterLeaving.RecipeAvailable.ShouldBeTrue();
        afterLeaving.ActualRecipe.ShouldBe(whileMember.ActualRecipe with { Available = false });
        (await hh.Owner.GetAsync($"/api/v1/recipes/{eaten}", ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>A private product in the plan is named only for its creator; a shared one for everybody. Figures stay.</summary>
    [Fact]
    public async Task GET_Meals_WithPrivateProduct_NamesItOnlyForItsCreator()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var kidSlot = await PutScheduleAsync(hh.Owner, hh.KidId);
        var mine = await CreateProductAsync(hh.Owner, "Secret", "Private");
        var shared = await CreateProductAsync(hh.Owner, "Shared", "Household");
        var entryId = await PlanAsync(hh.Owner, kidSlot, hh.KidId, HttpStatusCode.Created);
        await EatAsync(hh.Owner, entryId, mine, shared);

        var url = $"/api/v1/meals?personId={hh.KidId}";
        var forCreator = (await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>(url, ct))!.Single();
        var body = await hh.Adult.GetStringAsync(url, ct);
        var forAdult = (await hh.Adult.GetFromJsonAsync<List<MealEntryDto>>(url, ct))!.Single();

        forCreator.ActualProducts.ShouldAllBe(p => !p.Hidden);
        forCreator.ActualProducts.ShouldContain(p => p.ProductName.StartsWith("Secret-"));
        body.ShouldNotContain("Secret-");
        var hidden = forAdult.ActualProducts.Single(p => p.ProductId == mine);
        hidden.ProductName.ShouldBe("Private product");
        hidden.Hidden.ShouldBeTrue();
        var named = forAdult.ActualProducts.Single(p => p.ProductId == shared);
        named.ProductName.ShouldStartWith("Shared-");
        named.Hidden.ShouldBeFalse();
        forAdult.Calories.ShouldBe(forCreator.Calories);
        forAdult.Calories.ShouldBeGreaterThan(0);
    }

    /// <summary>A private product stays unnamed after it is deleted, and saving it again is still refused.</summary>
    [Fact]
    public async Task DeletedPrivateProduct_StaysUnnamed_AndCannotBeSavedAgain()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var kidSlot = await PutScheduleAsync(hh.Owner, hh.KidId);
        var mine = await CreateProductAsync(hh.Owner, "Secret", "Private");
        var entryId = await PlanAsync(hh.Owner, kidSlot, hh.KidId, HttpStatusCode.Created);
        await EatAsync(hh.Owner, entryId, mine);
        (await hh.Owner.DeleteAsync($"/api/v1/products/{mine}", ct)).EnsureSuccessStatusCode();

        var meal = (await hh.Adult.GetFromJsonAsync<List<MealEntryDto>>($"/api/v1/meals?personId={hh.KidId}", ct))!.Single();
        var save = await hh.Adult.PatchAsJsonAsync($"/api/v1/meals/{entryId}/override",
            new OverrideMealEntryRequest(null, [new ActualProductRequest(mine, 50m, "g")]), ct);

        meal.ActualProducts.ShouldHaveSingleItem().ProductName.ShouldBe("Private product");
        save.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>A shared product whose creator left the household is not private: it keeps its name, and the meal that holds it can be saved again.</summary>
    [Fact]
    public async Task SharedProductOfAFormerMember_KeepsItsName_AndCanBeSavedAgain()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var kidSlot = await PutScheduleAsync(hh.Owner, hh.KidId);
        var theirs = await CreateProductAsync(hh.Adult, "Shared", "Household");
        var entryId = await PlanAsync(hh.Owner, kidSlot, hh.KidId, HttpStatusCode.Created);
        await EatAsync(hh.Owner, entryId, theirs);
        var householdId = (await hh.Owner.GetFromJsonAsync<IdBody>("/api/households/me", ct))!.Id;
        (await hh.Owner.DeleteAsync($"/api/households/{householdId}/members/{hh.AdultId}", ct)).EnsureSuccessStatusCode();

        var meal = (await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>($"/api/v1/meals?personId={hh.KidId}", ct))!.Single();

        var product = meal.ActualProducts.ShouldHaveSingleItem();
        product.ProductName.ShouldStartWith("Shared-");
        product.Hidden.ShouldBeFalse();
        var save = await hh.Owner.PatchAsJsonAsync($"/api/v1/meals/{entryId}/override",
            new OverrideMealEntryRequest(null, [new ActualProductRequest(theirs, 100m, "g")]), ct);
        save.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>Another adult saves a managed member's meal again: products they cannot see are kept, with the amounts that were sent.</summary>
    [Fact]
    public async Task Override_KeepingAnotherAdultsPrivateProducts_Succeeds()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var kidSlot = await PutScheduleAsync(hh.Owner, hh.KidId);
        var first = await CreateProductAsync(hh.Owner, "Secret", "Private");
        var second = await CreateProductAsync(hh.Owner, "Secret", "Private");
        var entryId = await PlanAsync(hh.Owner, kidSlot, hh.KidId, HttpStatusCode.Created);
        await EatAsync(hh.Owner, entryId, first, second);

        var save = await hh.Adult.PatchAsJsonAsync($"/api/v1/meals/{entryId}/override",
            new OverrideMealEntryRequest(null, [new ActualProductRequest(first, 50m, "g"), new ActualProductRequest(second, 75m, "g")]), ct);

        save.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var meal = (await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>($"/api/v1/meals?personId={hh.KidId}", ct))!.Single();
        meal.ActualProducts.Select(p => (p.ProductId, p.Amount)).ShouldBe([(first, 50m), (second, 75m)], ignoreOrder: true);
        meal.ActualProducts.ShouldAllBe(p => p.ProductName.StartsWith("Secret-"));
    }

    /// <summary>The caller's own meal holds a product that its creator made private afterwards; it can still be saved.</summary>
    [Fact]
    public async Task Override_KeepingAProductGonePrivate_Succeeds_ButAddingOneReturns404()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var slot = await PutScheduleAsync(hh.Owner, null);
        var theirs = await CreateProductAsync(hh.Adult, "Secret", "Household");
        var other = await CreateProductAsync(hh.Adult, "Other", "Private");
        var entryId = await PlanAsync(hh.Owner, slot, null, HttpStatusCode.Created);
        await EatAsync(hh.Owner, entryId, theirs);
        (await hh.Adult.PutAsJsonAsync($"/api/v1/products/{theirs}",
            new UpdateProductRequest($"Secret-{theirs:N}", 100m, 5m, 10m, 2m, 1m, "g", null, null, "Private"), ct)).EnsureSuccessStatusCode();

        var keep = await hh.Owner.PatchAsJsonAsync($"/api/v1/meals/{entryId}/override",
            new OverrideMealEntryRequest(null, [new ActualProductRequest(theirs, 120m, "g")]), ct);
        var add = await hh.Owner.PatchAsJsonAsync($"/api/v1/meals/{entryId}/override",
            new OverrideMealEntryRequest(null, [new ActualProductRequest(theirs, 120m, "g"), new ActualProductRequest(other, 10m, "g")]), ct);

        keep.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        add.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>Renaming a managed member keeps their meal slots and planned meals, which show the new name.</summary>
    [Fact]
    public async Task Rename_OfManagedMember_KeepsMealsAndScheduleUnderTheNewName()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var kidSlot = await PutScheduleAsync(hh.Owner, hh.KidId);
        var entryId = await PlanAsync(hh.Owner, kidSlot, hh.KidId, HttpStatusCode.Created);
        var householdId = (await hh.Owner.GetFromJsonAsync<IdBody>("/api/households/me", ct))!.Id;

        var rename = await hh.Owner.PutAsJsonAsync(
            $"/api/households/{householdId}/members/{hh.KidId}/name", new { displayName = "Adam" }, ct);
        var meals = await hh.Owner.GetFromJsonAsync<List<MealEntryDto>>($"/api/v1/meals?personId={hh.KidId}", ct);
        var schedule = await hh.Owner.GetFromJsonAsync<MealScheduleConfigDto>($"/api/v1/meal-schedule?personId={hh.KidId}", ct);

        rename.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var meal = meals.ShouldNotBeNull().ShouldHaveSingleItem();
        meal.Id.ShouldBe(entryId);
        meal.PersonName.ShouldBe("Adam");
        var slot = schedule.ShouldNotBeNull().Slots.ShouldHaveSingleItem();
        slot.Id.ShouldBe(kidSlot);
    }

    /// <summary>A future meal of a managed member blocks deleting its recipe only while they are in the household.</summary>
    [Fact]
    public async Task DELETE_RecipePlannedForManagedMember_RefusedOnlyWhileTheyAreAMember()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var kidSlot = await PutScheduleAsync(hh.Owner, hh.KidId);
        await PlanAsync(hh.Owner, kidSlot, hh.KidId, HttpStatusCode.Created, hh.RecipeId);
        var householdId = (await hh.Owner.GetFromJsonAsync<IdBody>("/api/households/me", ct))!.Id;

        var whileMember = await hh.Owner.DeleteAsync($"/api/v1/recipes/{hh.RecipeId}", ct);
        (await hh.Owner.DeleteAsync($"/api/households/{householdId}/members/{hh.KidId}", ct)).EnsureSuccessStatusCode();
        var afterRemoval = await hh.Owner.DeleteAsync($"/api/v1/recipes/{hh.RecipeId}", ct);

        whileMember.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        afterRemoval.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>A snack is personal data: an adult records, edits and deletes one for a managed child, but not for another adult.</summary>
    [Fact]
    public async Task Snack_ForManagedChildOnly()
    {
        var ct = TestContext.Current.CancellationToken;
        var hh = await SetUpHouseholdAsync();
        var (adultSlot, kidSlot) = (await PutScheduleAsync(hh.Adult, null), await PutScheduleAsync(hh.Owner, hh.KidId));
        var created = await hh.Owner.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"mp-snack-{Guid.NewGuid():N}", 100m, 5m, 10m, 2m, 1m, "g", null, null), ct);
        ActualProductRequest[] products = [new(await created.Content.ReadFromJsonAsync<Guid>(ct), 50m, "g")];

        var forKid = await hh.Owner.PostAsJsonAsync("/api/v1/meals/snacks", new RecordSnackRequest(Today, kidSlot, products, PersonId: hh.KidId), ct);
        var forAdult = await hh.Owner.PostAsJsonAsync("/api/v1/meals/snacks", new RecordSnackRequest(Today, adultSlot, products, PersonId: hh.AdultId), ct);
        var snackId = await forKid.Content.ReadFromJsonAsync<Guid>(ct);
        var edit = await hh.Owner.PutAsJsonAsync($"/api/v1/meals/snacks/{snackId}", new UpdateSnackRequest(Today, kidSlot, products), ct);
        var editByChild = await hh.Child.PutAsJsonAsync($"/api/v1/meals/snacks/{snackId}", new UpdateSnackRequest(Today, kidSlot, products), ct);

        var own = await hh.Adult.PostAsJsonAsync("/api/v1/meals/snacks", new RecordSnackRequest(Today, adultSlot,
            [new ActualProductRequest(await (await hh.Adult.PostAsJsonAsync("/api/v1/products",
                new CreateProductRequest($"mp-own-{Guid.NewGuid():N}", 100m, 5m, 10m, 2m, 1m, "g", null, null), ct)).Content.ReadFromJsonAsync<Guid>(ct), 50m, "g")]), ct);
        var ownId = await own.Content.ReadFromJsonAsync<Guid>(ct);
        var deleteOfAdult = await hh.Owner.DeleteAsync($"/api/v1/meals/{ownId}", ct);
        var deleteOwn = await hh.Adult.DeleteAsync($"/api/v1/meals/{ownId}", ct);
        var deleteOfKid = await hh.Owner.DeleteAsync($"/api/v1/meals/{snackId}", ct);

        deleteOfAdult.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        deleteOwn.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        deleteOfKid.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        forKid.StatusCode.ShouldBe(HttpStatusCode.Created);
        forAdult.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        edit.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        editByChild.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    private async Task<Home> SetUpHouseholdAsync()
    {
        var ct = TestContext.Current.CancellationToken;
        var tag = Guid.NewGuid().ToString("N");

        var owner = _fx.ClientFor($"mp-owner-{tag}");
        (await owner.PostAsync("/api/persons/me/sync", null, ct)).EnsureSuccessStatusCode();
        (await owner.PostAsJsonAsync("/api/households", new { name = "Meal Plan Home" }, ct)).EnsureSuccessStatusCode();
        var householdId = (await owner.GetFromJsonAsync<IdBody>("/api/households/me", ct))!.Id;

        async Task<(HttpClient Client, Guid PersonId)> JoinAsync(string role)
        {
            var client = _fx.ClientFor($"mp-{role.ToLowerInvariant()}-{tag}");
            (await client.PostAsync("/api/persons/me/sync", null, ct)).EnsureSuccessStatusCode();
            var person = (await client.GetFromJsonAsync<IdBody>("/api/persons/me", ct))!;
            var add = await owner.PostAsJsonAsync($"/api/households/{householdId}/invitations",
                new { email = person.Email, role }, ct);
            add.EnsureSuccessStatusCode();
            var invitationId = (await add.Content.ReadFromJsonAsync<InvitationBody>(ct))!.InvitationId;
            (await client.PostAsync($"/api/households/invitations/{invitationId}/accept", null, ct)).EnsureSuccessStatusCode();
            return (client, person.Id);
        }

        var adult = await JoinAsync("Adult");
        var child = await JoinAsync("Child");
        var guest = await JoinAsync("Guest");

        var kid = await owner.PostAsJsonAsync($"/api/households/{householdId}/managed-members",
            new { displayName = "Kid", email = (string?)null, role = "Child", nickname = (string?)null }, ct);
        kid.EnsureSuccessStatusCode();
        var kidId = Guid.Parse(kid.Headers.Location!.OriginalString.Split('/')[^1]);

        var recipeId = await CreateRecipeAsync(owner);
        return new Home(owner, adult.Client, adult.PersonId, child.Client, guest.Client, kidId, recipeId);
    }

    private static async Task<Guid> PutScheduleAsync(HttpClient client, Guid? personId)
    {
        var ct = TestContext.Current.CancellationToken;
        var query = personId is null ? "" : $"?personId={personId}";
        (await client.PutAsJsonAsync($"/api/v1/meal-schedule{query}",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Breakfast", "07:00")]), ct)).EnsureSuccessStatusCode();
        var schedule = await client.GetFromJsonAsync<MealScheduleConfigDto>($"/api/v1/meal-schedule{query}", ct);
        return schedule!.Slots[0].Id;
    }

    private static async Task<Guid> PlanAsync(
        HttpClient client, Guid slotId, Guid? personId, HttpStatusCode expected, Guid? recipeId = null)
    {
        var ct = TestContext.Current.CancellationToken;
        recipeId ??= await CreateRecipeAsync(client); // a Guest cannot create one
        var response = await client.PostAsJsonAsync("/api/v1/meals",
            new CreateMealEntryRequest(Today, slotId, recipeId.Value, 1m, null, null, 0, personId), ct);

        response.StatusCode.ShouldBe(expected);
        return expected == HttpStatusCode.Created ? await response.Content.ReadFromJsonAsync<Guid>(ct) : Guid.Empty;
    }

    private static async Task<Guid> CreateRecipeAsync(HttpClient client, string? visibility = null)
    {
        var ct = TestContext.Current.CancellationToken;
        var product = await client.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"mp-prod-{Guid.NewGuid():N}", 100m, 5m, 10m, 2m, 1m, "g", null, null), ct);
        product.EnsureSuccessStatusCode();
        var productId = await product.Content.ReadFromJsonAsync<Guid>(ct);

        var recipe = await client.PostAsJsonAsync("/api/v1/recipes",
            new CreateRecipeRequest($"mp-recipe-{Guid.NewGuid():N}", null, null, 1, 5,
                [new RecipeIngredientRequest(productId, 100m, "g")], visibility), ct);
        recipe.EnsureSuccessStatusCode();
        return await recipe.Content.ReadFromJsonAsync<Guid>(ct);
    }

    private static async Task<Guid> CreateProductAsync(HttpClient client, string prefix, string visibility)
    {
        var ct = TestContext.Current.CancellationToken;
        var product = await client.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"{prefix}-{Guid.NewGuid():N}", 100m, 5m, 10m, 2m, 1m, "g", null, null, visibility), ct);
        product.EnsureSuccessStatusCode();
        return await product.Content.ReadFromJsonAsync<Guid>(ct);
    }

    private static async Task EatAsync(HttpClient client, Guid entryId, params Guid[] productIds)
        => (await client.PatchAsJsonAsync($"/api/v1/meals/{entryId}/override",
            new OverrideMealEntryRequest(null, [.. productIds.Select(id => new ActualProductRequest(id, 100m, "g"))]),
            TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();

    private sealed record Home(
        HttpClient Owner, HttpClient Adult, Guid AdultId, HttpClient Child, HttpClient Guest, Guid KidId, Guid RecipeId);

    private sealed record IdBody(Guid Id, string? Email = null);

    private sealed record InvitationBody(Guid InvitationId);
}
