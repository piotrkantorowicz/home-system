namespace DietPlanner.IntegrationTests.Workers;

using System.Net.Http.Json;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Workers;
using DietPlanner.Infrastructure.Persistence;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shared.Infrastructure.Messaging.Ef.Outbox;

/// <summary>#1323 — the messages of the diet planner use the language saved with the recipient's account, read from the real household module.</summary>
/// <param name="fx">Both databases and the shared host.</param>
public sealed class MessageLanguageTests(HouseholdShoppingListFixture fx) : IClassFixture<HouseholdShoppingListFixture>
{
    private static readonly string[] Kinds = ["GoalMilestoneReached", "MealMissed", "MealReminderDue", "WaterReminderDue", "WeeklySummaryDue"];

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Members of one household each get every kind of message in their own language, and in English when they chose none.</summary>
    [Fact]
    public async Task Messages_InOneHousehold_UseTheLanguageOfEachRecipient()
    {
        var tag = Guid.NewGuid().ToString("N");
        var (polish, english, undecided) = ($"lang-pl-{tag}", $"lang-en-{tag}", $"lang-none-{tag}");
        var owner = await SignInAsync(polish);
        (await owner.PostAsJsonAsync("/api/households", new { name = "Two languages" }, Ct)).EnsureSuccessStatusCode();
        await JoinAsync(owner, await SignInAsync(english));
        await JoinAsync(owner, await SignInAsync(undecided));
        await ChooseLanguageAsync(polish, "pl");
        await ChooseLanguageAsync(english, "en");

        foreach (var subject in new[] { polish, english, undecided })
            await EarnEveryMessageAsync(fx.ClientFor(subject));
        await using (var scope = fx.Factory.Services.CreateAsyncScope())
        {
            foreach (var job in scope.ServiceProvider.GetServices<IDietReminderJob>())
                await job.RunAsync(TestClock.UtcNow, Ct);
        }

        (await LanguagesByKindAsync(polish)).ShouldBe(Kinds.Select(kind => (kind, "pl")));
        (await LanguagesByKindAsync(english)).ShouldBe(Kinds.Select(kind => (kind, "en")));
        (await LanguagesByKindAsync(undecided)).ShouldBe(Kinds.Select(kind => (kind, "en")));
    }

    private async Task<HttpClient> SignInAsync(string subject)
    {
        var client = fx.ClientFor(subject);
        (await client.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        return client;
    }

    private static async Task JoinAsync(HttpClient owner, HttpClient client)
    {
        var householdId = (await owner.GetFromJsonAsync<IdBody>("/api/households/me", Ct))!.Id;
        var email = (await client.GetFromJsonAsync<IdBody>("/api/persons/me", Ct))!.Email;
        var invited = await owner.PostAsJsonAsync($"/api/households/{householdId}/invitations", new { email, role = "Adult" }, Ct);
        invited.EnsureSuccessStatusCode();
        var invitationId = (await invited.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;
        (await client.PostAsync($"/api/households/invitations/{invitationId}/accept", null, Ct)).EnsureSuccessStatusCode();
    }

    private async Task ChooseLanguageAsync(string subject, string language)
        => (await fx.ClientFor(subject).PatchAsJsonAsync("/api/persons/me/preferences", new { language }, Ct)).EnsureSuccessStatusCode();

    /// <summary>The clock stands at 12:00 on a Saturday in Warsaw: one meal is due, one is missed, and the week's summary is.</summary>
    private static async Task EarnEveryMessageAsync(HttpClient client)
    {
        var settings = new DietReminderSettingsRequest(
            MealRemindersEnabled: true,
            MealReminderLeadTimeMinutes: 15,
            MealMissedGraceMinutes: 30,
            WaterRemindersEnabled: true,
            WaterReminderIntervalMinutes: 60,
            WaterWindowStart: new TimeOnly(6, 0),
            WaterWindowEnd: new TimeOnly(22, 0),
            WeeklySummaryEnabled: true,
            WeeklySummaryDayOfWeek: TestClock.Today.DayOfWeek,
            WeeklySummaryTimeOfDay: new TimeOnly(8, 0),
            GoalAlertsEnabled: true);
        (await client.PutAsJsonAsync("/api/v1/diet-reminder-settings", settings, Ct)).EnsureSuccessStatusCode();

        (await client.PutAsJsonAsync("/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, "Breakfast", "08:00"), new MealSlotRequest(null, "Lunch", "12:10")]), Ct))
            .EnsureSuccessStatusCode();
        var schedule = await client.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct);
        var recipeId = await CreateRecipeAsync(client);
        foreach (var slot in schedule!.Slots)
        {
            (await client.PostAsJsonAsync("/api/v1/meals",
                new CreateMealEntryRequest(TestClock.Today, slot.Id, recipeId, 1m, null, null, 0, null), Ct)).EnsureSuccessStatusCode();
        }

        (await client.PostAsJsonAsync("/api/v1/profile",
            new ProfileRequest(new DateOnly(1990, 1, 1), "Male", 180m, 80m, 70m, "ModeratelyActive"), Ct)).EnsureSuccessStatusCode();
        await LogWeightAsync(client, TestClock.Today.AddDays(-1), 72m);
        await LogWeightAsync(client, TestClock.Today, 69m);
    }

    private static async Task<Guid> CreateRecipeAsync(HttpClient client)
    {
        var product = await client.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"lang-prod-{Guid.NewGuid():N}", 100m, 5m, 10m, 2m, 1m, "g", null, null, null), Ct);
        product.EnsureSuccessStatusCode();
        var productId = await product.Content.ReadFromJsonAsync<Guid>(Ct);
        var recipe = await client.PostAsJsonAsync("/api/v1/recipes",
            new CreateRecipeRequest($"lang-recipe-{Guid.NewGuid():N}", null, null, 1, null,
                [new RecipeIngredientRequest(productId, 200m, "g")], null), Ct);
        recipe.EnsureSuccessStatusCode();
        return await recipe.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private static async Task LogWeightAsync(HttpClient client, DateOnly date, decimal weightKg)
        => (await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(date, weightKg), Ct)).EnsureSuccessStatusCode();

    private async Task<IReadOnlyList<(string Kind, string Language)>> LanguagesByKindAsync(string subject)
    {
        await using var scope = fx.Factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DietPlannerDbContext>();
        List<OutboxMessageEntity> rows = await db.Set<OutboxMessageEntity>().AsNoTracking().ToListAsync(Ct);

        return rows
            .Where(row => row.Payload.Contains(subject, StringComparison.Ordinal))
            .Select(row => (Kinds.Single(kind => row.EventType.Contains(kind, StringComparison.Ordinal)), LanguageOf(row.Payload)))
            .OrderBy(message => message.Item1, StringComparer.Ordinal)
            .ToList();
    }

    private static string LanguageOf(string payload)
    {
        using var json = JsonDocument.Parse(payload);
        return json.RootElement.EnumerateObject()
            .Single(p => p.Name.Equals("Locale", StringComparison.OrdinalIgnoreCase)).Value.GetString() ?? "none";
    }

    private sealed record IdBody(Guid Id, string? Email = null);

    private sealed record InvitationBody(Guid InvitationId);
}
