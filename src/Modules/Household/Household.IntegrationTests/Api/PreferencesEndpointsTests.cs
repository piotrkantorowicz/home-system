namespace Household.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Household.Contracts.Interfaces;
using Household.Infrastructure.Persistence;
using Household.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

/// <summary>#993 — preferences are saved with the signed-in account and apply on every device.</summary>
public sealed class PreferencesEndpointsTests : IClassFixture<HouseholdDatabaseFixture>, IDisposable
{
    private const string Preferences = "/api/persons/me/preferences";
    private static readonly Body Nothing = new(null, null, null, null, null, null, null, null);

    private readonly HouseholdApiFactory _factory;
    private readonly string _connectionString;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public PreferencesEndpointsTests(HouseholdDatabaseFixture fixture)
    {
        _connectionString = fixture.ConnectionString;
        _factory = new HouseholdApiFactory(_connectionString);
    }

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>A new account, with no person and no household, has chosen nothing.</summary>
    [Fact]
    public async Task Get_ForANewAccount_ReturnsNothingChosen()
    {
        var client = Client();

        (await GetAsync(client)).ShouldBe(Nothing);
    }

    /// <summary>Only the fields that are sent change, and every device of the account reads them.</summary>
    [Fact]
    public async Task Patch_ChangesOnlyTheSentFields()
    {
        var sub = Subject();
        var first = _factory.CreateClientFor(sub);
        await PatchAsync(first, new { language = "pl", theme = "dark", thinSpaceThousands = false });

        var answer = await PatchAsync(first, new { theme = "light", weightUnit = "lb" });

        var expected = Nothing with { Language = "pl", Theme = "light", WeightUnit = "lb", ThinSpaceThousands = false };
        answer.ShouldBe(expected);
        (await GetAsync(_factory.CreateClientFor(sub))).ShouldBe(expected);
    }

    /// <summary>Every field takes each value the app offers.</summary>
    [Fact]
    public async Task Patch_WithEveryField_SavesThemAll()
    {
        var all = new Body("en", "system", "ocean", "kJ", "kg", "oz", "sunday", true);

        var answer = await PatchAsync(Client(), all);

        answer.ShouldBe(all);
    }

    /// <summary>A device that takes its old settings over writes only what the account does not have yet.</summary>
    [Fact]
    public async Task Patch_FillOnly_KeepsWhatTheAccountHas()
    {
        var client = Client();
        await PatchAsync(client, new { theme = "dark" });

        var answer = await PatchAsync(client, new { theme = "light", palette = "peach", fillOnly = true });

        answer.ShouldBe(Nothing with { Theme = "dark", Palette = "peach" });
    }

    /// <summary>An unknown value is refused with the name of its field, and nothing else in the request is saved.</summary>
    /// <param name="field">The field in the request.</param>
    /// <param name="property">The name the answer gives it.</param>
    [Theory]
    [InlineData("language", "Language")]
    [InlineData("theme", "Theme")]
    [InlineData("palette", "Palette")]
    [InlineData("energyUnit", "EnergyUnit")]
    [InlineData("weightUnit", "WeightUnit")]
    [InlineData("volumeUnit", "VolumeUnit")]
    [InlineData("weekStart", "WeekStart")]
    public async Task Patch_WithAnUnknownValue_Returns400NamingTheField(string field, string property)
    {
        var client = Client();
        var body = new Dictionary<string, object> { ["thinSpaceThousands"] = true, [field] = "nonsense" };

        var response = await client.PatchAsJsonAsync(Preferences, body, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        problem.GetProperty("errors").EnumerateObject().Select(e => e.Name).ShouldBe([property]);
        (await GetAsync(client)).ShouldBe(Nothing);
    }

    /// <summary>A stored value that the app no longer knows reads as not chosen, and the others are kept.</summary>
    [Fact]
    public async Task Get_WithAStoredValueThatIsNoLongerKnown_ReturnsItAsNotChosen()
    {
        var sub = Subject();
        var client = _factory.CreateClientFor(sub);
        await PatchAsync(client, new { palette = "ocean", theme = "dark" });
        await using (var db = Db())
        {
            await db.Database.ExecuteSqlAsync($"UPDATE user_preferences SET palette = 'sepia' WHERE auth_subject = {sub}", Ct);
        }

        (await GetAsync(client)).ShouldBe(Nothing with { Theme = "dark" });
        (await PatchAsync(client, new { palette = "lime", fillOnly = true })).Palette.ShouldBe("lime");
    }

    /// <summary>The account comes from the token only: one person never reads or writes another's preferences.</summary>
    [Fact]
    public async Task Preferences_BelongToTheAccountOfTheTokenOnly()
    {
        var alice = Subject();
        var bob = Subject();
        await PatchAsync(_factory.CreateClientFor(alice), new { theme = "dark" });

        var answer = await PatchAsync(
            _factory.CreateClientFor(bob),
            new { theme = "light", authSubject = alice, sub = alice, userId = alice });

        answer.ShouldBe(Nothing with { Theme = "light" });
        (await GetAsync(_factory.CreateClientFor(alice))).ShouldBe(Nothing with { Theme = "dark" });
        var other = _factory.CreateClientFor(bob);
        (await other.GetFromJsonAsync<Body>($"{Preferences}?authSubject={Uri.EscapeDataString(alice)}", Ct))!
            .Theme.ShouldBe("light");
    }

    /// <summary>Without authentication nothing is read or written.</summary>
    [Fact]
    public async Task Preferences_WithoutAuthentication_Return401()
    {
        var client = _factory.CreateClient();

        (await client.GetAsync(Preferences, Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await client.PatchAsJsonAsync(Preferences, new { theme = "dark" }, Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    /// <summary>Two devices that change different settings at once both keep theirs, the very first save included.</summary>
    [Fact]
    public async Task Patch_DifferentFieldsAtOnce_KeepsThemAll()
    {
        object[] changes =
        [
            new { language = "pl" }, new { theme = "dark" }, new { palette = "lilac" }, new { energyUnit = "kJ" },
            new { weightUnit = "lb" }, new { volumeUnit = "L" }, new { weekStart = "sunday" }, new { thinSpaceThousands = false },
        ];

        // The first save of an account is the one that can collide, so several new accounts, and their clients are
        // made beforehand: creating one takes long enough for the requests to run one after another.
        var accounts = Enumerable.Range(0, 20)
            .Select(_ => Subject())
            .Select(sub => (Sub: sub, Clients: changes.Select(_ => _factory.CreateClientFor(sub)).ToArray()))
            .ToArray();

        var responses = await Task.WhenAll(accounts.SelectMany(
            account => changes.Select((change, i) => account.Clients[i].PatchAsJsonAsync(Preferences, change, Ct))));

        responses.ShouldAllBe(r => r.StatusCode == HttpStatusCode.OK);
        var expected = new Body("pl", "dark", "lilac", "kJ", "lb", "L", "sunday", false);
        foreach (var (sub, _) in accounts)
            (await GetAsync(_factory.CreateClientFor(sub))).ShouldBe(expected);
    }

    /// <summary>A managed member has no settings; the account that takes the profile over keeps its own.</summary>
    [Fact]
    public async Task Preferences_FollowTheAccountThroughAProfileTakeover_AndOutOfTheHousehold()
    {
        var owner = Client();
        (await owner.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        var created = await owner.PostAsJsonAsync("/api/households", new { name = "Preferences House" }, Ct);
        var householdId = created.Headers.Location!.ToString().Split('/')[^1];
        var email = $"{Guid.NewGuid():N}@example.com";
        var early = _factory.CreateClientFor(Subject(), email: email, name: "Early Bird");
        (await early.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        await PatchAsync(early, new { theme = "dark" });
        var added = await owner.PostAsJsonAsync(
            $"/api/households/{householdId}/managed-members", new { displayName = "Kiddo", role = "Child" }, Ct);
        added.EnsureSuccessStatusCode();
        var members = (await owner.GetFromJsonAsync<JsonElement>("/api/households/me", Ct)).GetProperty("members");
        var kidId = members.EnumerateArray().Single(m => m.GetProperty("displayName").GetString() == "Kiddo")
            .GetProperty("personId").GetString();
        (await owner.PostAsJsonAsync($"/api/households/{householdId}/members/{kidId}/convert-to-account", new { email }, Ct))
            .EnsureSuccessStatusCode();

        (await early.PostAsync($"/api/persons/me/takeover-requests/{kidId}/accept", null, Ct)).EnsureSuccessStatusCode();

        (await GetAsync(early)).Theme.ShouldBe("dark");
        (await early.PostAsync($"/api/households/{householdId}/leave", null, Ct)).EnsureSuccessStatusCode();
        (await GetAsync(early)).Theme.ShouldBe("dark");
    }

    /// <summary>Other modules read the saved language of an account; one that chose nothing, or does not exist, has none.</summary>
    [Fact]
    public async Task GetLanguageForAccount_ReturnsOnlyASavedLanguageThatTheAppOffers()
    {
        var (polish, undecided, outdated) = (Subject(), Subject(), Subject());
        await PatchAsync(_factory.CreateClientFor(polish), new { language = "pl" });
        await PatchAsync(_factory.CreateClientFor(undecided), new { theme = "dark" });
        await PatchAsync(_factory.CreateClientFor(outdated), new { language = "pl" });
        await using (var db = Db())
            await db.Database.ExecuteSqlAsync($"UPDATE user_preferences SET language = 'de' WHERE auth_subject = {outdated}", Ct);
        using var scope = _factory.Services.CreateScope();
        var households = scope.ServiceProvider.GetRequiredService<IHouseholdQueryService>();

        (await households.GetLanguageForAccountAsync(polish, Ct)).ShouldBe("pl");
        (await households.GetLanguageForAccountAsync(undecided, Ct)).ShouldBeNull();
        (await households.GetLanguageForAccountAsync(outdated, Ct)).ShouldBeNull();
        (await households.GetLanguageForAccountAsync(Subject(), Ct)).ShouldBeNull();
    }

    private static string Subject() => $"auth|{Guid.NewGuid():N}";

    private HttpClient Client() => _factory.CreateClientFor(Subject());

    private static async Task<Body> GetAsync(HttpClient client)
        => (await client.GetFromJsonAsync<Body>(Preferences, Ct))!;

    private static async Task<Body> PatchAsync(HttpClient client, object changes)
    {
        var response = await client.PatchAsJsonAsync(Preferences, changes, Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<Body>(Ct))!;
    }

    private HouseholdDbContext Db()
        => new(new DbContextOptionsBuilder<HouseholdDbContext>().UseNpgsql(_connectionString).Options);

    private sealed record Body(
        string? Language, string? Theme, string? Palette, string? EnergyUnit, string? WeightUnit, string? VolumeUnit,
        string? WeekStart, bool? ThinSpaceThousands);
}
