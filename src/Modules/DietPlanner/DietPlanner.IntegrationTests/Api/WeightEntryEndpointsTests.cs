namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetProfile;
using DietPlanner.Application.Queries.GetWeightEntries;
using DietPlanner.IntegrationTests.Infrastructure;

/// <summary>HTTP integration tests for the <c>WeightEntry</c> endpoints: request → dispatcher → handler → PostgreSQL (Testcontainers) → response.</summary>
public sealed class WeightEntryEndpointsTests : IClassFixture<DatabaseFixture>
{
    private static readonly DateOnly Today = TestClock.Today;

    private readonly DatabaseFixture _db;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="db">The shared database container fixture.</param>
    public WeightEntryEndpointsTests(DatabaseFixture db) => _db = db;

    private HttpClient CreateClient(string userId)
        => _db.ClientFor(userId);

    private static async Task EnsureProfileExists(HttpClient client)
    {
        var existing = await client.GetAsync("/api/v1/profile");
        if (existing.StatusCode == HttpStatusCode.OK) return;

        var request = new ProfileRequest(
            new DateOnly(1990, 1, 1), "Male", 180m, 80m, 75m, "ModeratelyActive");
        var response = await client.PostAsJsonAsync("/api/v1/profile", request);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    /// <summary>With valid request: <c>POST</c> weight entry returns 201.</summary>
    [Fact]
    public async Task POST_WeightEntry_WithValidRequest_Returns201()
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        var response = await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today, 78.5m), cancellationToken: TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var body = await response.Content.ReadFromJsonAsync<LogWeightEntryResponse>(cancellationToken: TestContext.Current.CancellationToken);
        body.ShouldNotBeNull();
        body.Created.ShouldBeTrue();
    }

    /// <summary>Same date twice: <c>POST</c> weight entry updates existing.</summary>
    [Fact]
    public async Task POST_WeightEntry_SameDateTwice_UpdatesExisting()
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        var first = await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today, 80m), cancellationToken: TestContext.Current.CancellationToken);
        first.StatusCode.ShouldBe(HttpStatusCode.Created);
        var firstBody = await first.Content.ReadFromJsonAsync<LogWeightEntryResponse>(cancellationToken: TestContext.Current.CancellationToken);

        var second = await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today, 79m), cancellationToken: TestContext.Current.CancellationToken);
        second.StatusCode.ShouldBe(HttpStatusCode.Created);
        var secondBody = await second.Content.ReadFromJsonAsync<LogWeightEntryResponse>(cancellationToken: TestContext.Current.CancellationToken);

        secondBody.ShouldNotBeNull();
        secondBody.Created.ShouldBeFalse();
        secondBody.Id.ShouldBe(firstBody!.Id);
    }

    /// <summary><c>POST</c> weight entry updates profile current weight.</summary>
    [Fact]
    public async Task POST_WeightEntry_UpdatesProfileCurrentWeight()
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        var response = await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today, 72.5m), cancellationToken: TestContext.Current.CancellationToken);
        response.StatusCode.ShouldBe(HttpStatusCode.Created);

        var profileResponse = await client.GetAsync("/api/v1/profile", TestContext.Current.CancellationToken);
        profileResponse.StatusCode.ShouldBe(HttpStatusCode.OK);
        var profile = await profileResponse.Content.ReadFromJsonAsync<UserProfileDto>(cancellationToken: TestContext.Current.CancellationToken);
        profile!.CurrentWeightKg.ShouldBe(72.5m);
    }

    /// <summary>With invalid weight: <c>POST</c> weight entry returns 400.</summary>
    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(1000)]
    public async Task POST_WeightEntry_WithInvalidWeight_Returns400(decimal weight)
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        var response = await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today, weight), cancellationToken: TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary>The day after the UTC day is today east of UTC: <c>POST</c> weight entry returns 201.</summary>
    [Fact]
    public async Task POST_WeightEntry_WithDayAfterUtcDay_Returns201()
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        var response = await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today.AddDays(1), 80m), cancellationToken: TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    /// <summary>With future date: <c>POST</c> weight entry returns 400.</summary>
    [Fact]
    public async Task POST_WeightEntry_WithFutureDate_Returns400()
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        var response = await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today.AddDays(2), 80m), cancellationToken: TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary><c>GET</c> weight entries returns ordered by date ascending.</summary>
    [Fact]
    public async Task GET_WeightEntries_ReturnsOrderedByDateAscending()
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today.AddDays(-2), 81m), cancellationToken: TestContext.Current.CancellationToken);
        await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today, 80m), cancellationToken: TestContext.Current.CancellationToken);
        await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today.AddDays(-1), 80.5m), cancellationToken: TestContext.Current.CancellationToken);

        var response = await client.GetAsync("/api/v1/weight-entries", TestContext.Current.CancellationToken);
        response.StatusCode.ShouldBe(HttpStatusCode.OK);

        var entries = await response.Content.ReadFromJsonAsync<IReadOnlyList<WeightEntryDto>>(cancellationToken: TestContext.Current.CancellationToken);
        entries.ShouldNotBeNull();
        entries.Count.ShouldBe(3);
        entries[0].Date.ShouldBe(Today.AddDays(-2));
        entries[1].Date.ShouldBe(Today.AddDays(-1));
        entries[2].Date.ShouldBe(Today);
    }

    /// <summary>With from greater than to: <c>GET</c> weight entries returns 400.</summary>
    [Fact]
    public async Task GET_WeightEntries_WithFromGreaterThanTo_Returns400()
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        var response = await client.GetAsync($"/api/v1/weight-entries?from={Today:yyyy-MM-dd}&to={Today.AddDays(-5):yyyy-MM-dd}", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <summary><c>DELETE</c> weight entry returns 204 and recomputes profile current weight.</summary>
    [Fact]
    public async Task DELETE_WeightEntry_Returns204AndRecomputesProfileCurrentWeight()
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        var olderResponse = await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today.AddDays(-1), 81m), cancellationToken: TestContext.Current.CancellationToken);
        olderResponse.EnsureSuccessStatusCode();
        var latestResponse = await client.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today, 80m), cancellationToken: TestContext.Current.CancellationToken);
        var latestBody = await latestResponse.Content.ReadFromJsonAsync<LogWeightEntryResponse>(cancellationToken: TestContext.Current.CancellationToken);

        var deleteResponse = await client.DeleteAsync($"/api/v1/weight-entries/{latestBody!.Id}", TestContext.Current.CancellationToken);
        deleteResponse.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var profile = await client.GetFromJsonAsync<UserProfileDto>("/api/v1/profile", cancellationToken: TestContext.Current.CancellationToken);
        profile!.CurrentWeightKg.ShouldBe(81m);
    }

    /// <summary>Non existent: <c>DELETE</c> weight entry returns 404.</summary>
    [Fact]
    public async Task DELETE_WeightEntry_NonExistent_Returns404()
    {
        var client = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(client);

        var response = await client.DeleteAsync($"/api/v1/weight-entries/{Guid.NewGuid()}", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    /// <summary>Other user entry: <c>DELETE</c> weight entry returns 404.</summary>
    [Fact]
    public async Task DELETE_WeightEntry_OtherUserEntry_Returns404()
    {
        var owner = $"weight-user-{Guid.NewGuid():N}";
        var ownerClient = CreateClient(owner);
        await EnsureProfileExists(ownerClient);

        var created = await ownerClient.PostAsJsonAsync("/api/v1/weight-entries", new LogWeightEntryRequest(Today, 80m), cancellationToken: TestContext.Current.CancellationToken);
        var body = await created.Content.ReadFromJsonAsync<LogWeightEntryResponse>(cancellationToken: TestContext.Current.CancellationToken);

        var otherClient = CreateClient($"weight-user-{Guid.NewGuid():N}");
        await EnsureProfileExists(otherClient);

        var response = await otherClient.DeleteAsync($"/api/v1/weight-entries/{body!.Id}", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }
}
