namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Queries.GetGoal;
using DietPlanner.IntegrationTests.Infrastructure;

/// <summary>HTTP integration tests for the <c>Goal</c> endpoints: request → dispatcher → handler → PostgreSQL (Testcontainers) → response.</summary>
[Collection(DatabaseCollectionDefinition.Name)]
public sealed class GoalEndpointsTests
{
    private readonly string _connectionString;
    private readonly HttpClient _client;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="db">The shared database container fixture.</param>
    public GoalEndpointsTests(DatabaseFixture db)
    {
        _connectionString = db.ConnectionString;
        _client = new DietPlannerWebApplicationFactory(db.ConnectionString).CreateClient();
    }

    /// <summary><c>GET</c> goals returns ok.</summary>
    [Fact]
    public async Task GET_Goals_ReturnsOk()
    {
        var response = await _client.GetAsync("/api/v1/goals", TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>With valid request: <c>POST</c> goal returns 201.</summary>
    [Fact]
    public async Task POST_Goal_WithValidRequest_Returns201()
    {
        var request = new GoalRequest(2000, 150m, 250m, 70m, 30m);

        var response = await _client.PostAsJsonAsync("/api/v1/goals", request, cancellationToken: TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    /// <summary>The plan start date defaults to today, is editable, and survives an update that omits it.</summary>
    [Fact]
    public async Task Goal_PlanStartDate_RoundTrips()
    {
        var ct = TestContext.Current.CancellationToken;
        var client = new DietPlannerWebApplicationFactory(_connectionString, $"plan-{Guid.CreateVersion7()}").CreateClient();
        async Task<DateOnly?> StartDate() => (await client.GetFromJsonAsync<GoalDto>("/api/v1/goals", ct))!.PlanStartDate;

        (await client.PostAsJsonAsync("/api/v1/goals", new GoalRequest(2000, null, null, null, null), ct))
            .StatusCode.ShouldBe(HttpStatusCode.Created);
        (await StartDate()).ShouldBe(DateOnly.FromDateTime(TestClock.UtcNow));

        var edited = new DateOnly(2025, 12, 29);
        (await client.PutAsJsonAsync("/api/v1/goals", new GoalRequest(2000, null, null, null, null, edited), ct))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await StartDate()).ShouldBe(edited);

        (await client.PutAsJsonAsync("/api/v1/goals", new GoalRequest(1800, null, null, null, null), ct))
            .StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await StartDate()).ShouldBe(edited);
    }
}
