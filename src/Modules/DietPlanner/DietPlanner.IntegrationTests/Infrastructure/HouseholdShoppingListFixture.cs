namespace DietPlanner.IntegrationTests.Infrastructure;

using DietPlanner.Infrastructure.Persistence;
using global::Household.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Shared.Testing.Postgres;

/// <summary>
/// Stands up separate DietPlanner and Household databases so a test can exercise the
/// cross-module shopping-list aggregation (#223), plus one host shared by every test of the class.
/// Tests act as different users through <see cref="ClientFor"/> instead of booting a host per user.
/// </summary>
/// <param name="server">The PostgreSQL server of the test project.</param>
public sealed class HouseholdShoppingListFixture(PostgresServer server) : IAsyncLifetime
{
    /// <summary>Connection string of the DietPlanner database.</summary>
    public string DietPlannerConnectionString { get; private set; } = "";

    /// <summary>Connection string of the Household database.</summary>
    public string HouseholdConnectionString { get; private set; } = "";

    private DietPlannerWebApplicationFactory? _factory;

    /// <summary>The host shared by the class; booted once in <see cref="InitializeAsync"/>.</summary>
    public DietPlannerWebApplicationFactory Factory => _factory ?? throw new InvalidOperationException("Fixture not initialized.");

    /// <summary>An HTTP client authenticated as <paramref name="subject"/> against the shared host.</summary>
    /// <param name="subject">The auth subject every request of the client carries.</param>
    /// <returns>The client.</returns>
    public HttpClient ClientFor(string subject)
    {
        var client = Factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthHandler.UserHeader, subject);
        return client;
    }

    /// <summary>Creates both databases and the DietPlanner schema, boots the shared host and migrates Household.</summary>
    public async ValueTask InitializeAsync()
    {
        DietPlannerConnectionString = await server.CreateDatabaseAsync("dietplanner");
        HouseholdConnectionString = await server.CreateDatabaseAsync("household");

        await using (var dp = new DietPlannerDbContext(
            new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(DietPlannerConnectionString).Options))
        {
            await dp.Database.EnsureCreatedAsync();
        }

        // Booted here, outside any test, so TestHostTracker leaves it alone and it lives as long as the fixture.
        _factory = new DietPlannerWebApplicationFactory(
            DietPlannerConnectionString,
            settings: new Dictionary<string, string?> { ["ConnectionStrings:Household"] = HouseholdConnectionString });
        await _factory.Services.MigrateHouseholdDatabaseAsync(NullLogger.Instance, CancellationToken.None);
    }

    /// <summary>Disposes the shared host, then drops both databases.</summary>
    public async ValueTask DisposeAsync()
    {
        if (_factory is not null)
            await _factory.DisposeAsync();
        await server.DropDatabaseAsync(DietPlannerConnectionString);
        await server.DropDatabaseAsync(HouseholdConnectionString);
    }
}
