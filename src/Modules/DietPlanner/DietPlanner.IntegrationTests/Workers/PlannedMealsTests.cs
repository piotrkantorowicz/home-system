namespace DietPlanner.IntegrationTests.Workers;

using System.Net.Http.Json;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Workers;
using DietPlanner.Contracts.Events;
using DietPlanner.Infrastructure.Persistence;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shared.Infrastructure.Messaging.Ef.Outbox;

/// <summary>#1360 — a member is told once about the meals that another member planned for them, with the real household module.</summary>
/// <param name="fx">Both databases and the shared host.</param>
public sealed class PlannedMealsTests(HouseholdShoppingListFixture fx) : IClassFixture<HouseholdShoppingListFixture>
{
    private static readonly DateTime Later = TestClock.UtcNow.AddMinutes(3);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Meals planned one request at a time become one message, sent once, only after the planner is done.</summary>
    [Fact]
    public async Task Meals_PlannedForAnotherMember_CauseOneMessageOnceThePlannerIsDone()
    {
        var home = await SetUpAsync();
        foreach (var day in new[] { 1, 0, 2 })
            await PlanAsync(home, home.BenId, TestClock.Today.AddDays(day));

        await RunJobAsync(TestClock.UtcNow.AddMinutes(1));
        (await MessagesToAsync(home.BenSubject)).ShouldBeEmpty();

        await RunJobAsync(Later);
        await RunJobAsync(Later.AddMinutes(1));

        (await MessagesToAsync(home.BenSubject)).ShouldHaveSingleItem().ShouldSatisfyAllConditions(
            m => m.MealCount.ShouldBe(3),
            m => m.FirstDate.ShouldBe(TestClock.Today),
            m => m.LastDate.ShouldBe(TestClock.Today.AddDays(2)),
            m => m.PlannedByName.ShouldNotBeNullOrWhiteSpace());
    }

    /// <summary>A request that is sent again after a lost answer counts once, and a deleted meal not at all.</summary>
    [Fact]
    public async Task Meals_SentAgainOrDeleted_AreNotCounted()
    {
        var home = await SetUpAsync();
        var requestId = Guid.NewGuid();
        var first = await PlanAsync(home, home.BenId, TestClock.Today, requestId);
        (await PlanAsync(home, home.BenId, TestClock.Today, requestId)).ShouldBe(first);
        var deleted = await PlanAsync(home, home.BenId, TestClock.Today.AddDays(5));
        (await home.Ann.DeleteAsync($"/api/v1/meals/{deleted}", Ct)).EnsureSuccessStatusCode();

        await RunJobAsync(Later);

        (await MessagesToAsync(home.BenSubject)).ShouldHaveSingleItem().ShouldSatisfyAllConditions(
            m => m.MealCount.ShouldBe(1),
            m => m.LastDate.ShouldBe(TestClock.Today));
    }

    /// <summary>Nobody is told about their own meals, and planning for a managed member works without a message.</summary>
    [Fact]
    public async Task Meals_PlannedForOneselfOrAManagedMember_CauseNoMessage()
    {
        var home = await SetUpAsync();
        await PlanAsync(home, home.AnnId, TestClock.Today);
        await PlanAsync(home, home.KidId, TestClock.Today);

        await using var scope = fx.Factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DietPlannerDbContext>();
        (await db.PlannedMealNotices.CountAsync(n => n.PlannedByPersonId == home.AnnId, Ct)).ShouldBe(0);
        await RunJobAsync(Later);

        (await MessagesToAsync(home.AnnSubject)).ShouldBeEmpty();
    }

    private async Task RunJobAsync(DateTime nowUtc)
    {
        await using var scope = fx.Factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetServices<IDietReminderJob>().Single(j => j.Name == "PlannedMealsJob").RunAsync(nowUtc, Ct);
    }

    private async Task<List<MealsPlannedIntegrationEvent>> MessagesToAsync(string subject)
    {
        await using var scope = fx.Factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DietPlannerDbContext>();
        List<OutboxMessageEntity> rows = await db.Set<OutboxMessageEntity>().AsNoTracking()
            .Where(row => row.EventType.Contains("MealsPlannedIntegrationEvent")).ToListAsync(Ct);

        return [.. rows
            .Select(row => JsonSerializer.Deserialize<MealsPlannedIntegrationEvent>(row.Payload, JsonSerializerOptions.Web)!)
            .Where(message => message.UserId == subject)];
    }

    private async Task<Home> SetUpAsync()
    {
        var tag = Guid.NewGuid().ToString("N");
        var (annSubject, benSubject) = ($"plan-ann-{tag}", $"plan-ben-{tag}");
        var (ann, ben) = (fx.ClientFor(annSubject), fx.ClientFor(benSubject));
        foreach (var client in new[] { ann, ben })
            (await client.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        (await ann.PostAsJsonAsync("/api/households", new { name = "Planned Meals" }, Ct)).EnsureSuccessStatusCode();
        var householdId = (await ann.GetFromJsonAsync<IdBody>("/api/households/me", Ct))!.Id;
        var annId = (await ann.GetFromJsonAsync<IdBody>("/api/persons/me", Ct))!.Id;
        var benPerson = (await ben.GetFromJsonAsync<IdBody>("/api/persons/me", Ct))!;

        var invited = await ann.PostAsJsonAsync($"/api/households/{householdId}/invitations", new { email = benPerson.Email, role = "Adult" }, Ct);
        invited.EnsureSuccessStatusCode();
        var invitationId = (await invited.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;
        (await ben.PostAsync($"/api/households/invitations/{invitationId}/accept", null, Ct)).EnsureSuccessStatusCode();

        var kid = await ann.PostAsJsonAsync($"/api/households/{householdId}/managed-members",
            new { displayName = "Kid", email = (string?)null, role = "Child", nickname = (string?)null }, Ct);
        kid.EnsureSuccessStatusCode();
        var kidId = Guid.Parse(kid.Headers.Location!.OriginalString.Split('/')[^1]);

        Dictionary<Guid, Guid> slots = new()
        {
            [annId] = await PutScheduleAsync(ann, ""),
            [benPerson.Id] = await PutScheduleAsync(ben, ""),
            [kidId] = await PutScheduleAsync(ann, $"?personId={kidId}"),
        };
        return new Home(ann, annSubject, annId, benSubject, benPerson.Id, kidId, slots, await CreateRecipeAsync(ann));
    }

    private static async Task<Guid> PutScheduleAsync(HttpClient client, string query)
    {
        (await client.PutAsJsonAsync($"/api/v1/meal-schedule{query}",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Lunch", "12:00")]), Ct)).EnsureSuccessStatusCode();
        return (await client.GetFromJsonAsync<MealScheduleConfigDto>($"/api/v1/meal-schedule{query}", Ct))!.Slots[0].Id;
    }

    private static async Task<Guid> CreateRecipeAsync(HttpClient client)
    {
        var product = await client.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"plan-prod-{Guid.NewGuid():N}", 100m, 5m, 10m, 2m, 1m, "g", null, null), Ct);
        product.EnsureSuccessStatusCode();
        var productId = await product.Content.ReadFromJsonAsync<Guid>(Ct);
        var recipe = await client.PostAsJsonAsync("/api/v1/recipes",
            new CreateRecipeRequest($"plan-recipe-{Guid.NewGuid():N}", null, null, 1, null,
                [new RecipeIngredientRequest(productId, 100m, "g")], null), Ct);
        recipe.EnsureSuccessStatusCode();
        return await recipe.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private static async Task<Guid> PlanAsync(Home home, Guid personId, DateOnly date, Guid? requestId = null)
    {
        var response = await home.Ann.PostAsJsonAsync("/api/v1/meals",
            new CreateMealEntryRequest(date, home.Slots[personId], home.RecipeId, 1m, null, null, 0, personId, requestId), Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private sealed record Home(HttpClient Ann, string AnnSubject, Guid AnnId, string BenSubject, Guid BenId, Guid KidId,
        IReadOnlyDictionary<Guid, Guid> Slots, Guid RecipeId);

    private sealed record IdBody(Guid Id, string? Email = null);

    private sealed record InvitationBody(Guid InvitationId);
}
