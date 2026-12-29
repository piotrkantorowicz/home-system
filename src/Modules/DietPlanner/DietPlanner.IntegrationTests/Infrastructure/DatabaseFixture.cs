namespace DietPlanner.IntegrationTests.Infrastructure;

using DietPlanner.Infrastructure.Persistence;
using DietPlanner.IntegrationTests.Mcp;
using Microsoft.EntityFrameworkCore;
using Shared.Testing.Postgres;

/// <summary>
/// A PostgreSQL database with the schema created from the EF model. Most classes take it as an
/// <c>IClassFixture</c> — one database per class, so classes run in parallel without sharing data;
/// <see cref="DatabaseCollectionDefinition"/> shares one for the classes that need it alongside another fixture.
/// </summary>
/// <param name="server">The PostgreSQL server of the test project.</param>
public sealed class DatabaseFixture(PostgresServer server) : IAsyncLifetime
{
    private readonly Lock _hostLock = new();
    private DietPlannerWebApplicationFactory? _host;

    /// <summary>
    /// An HTTP client authenticated as <paramref name="subject"/> against a host shared by the fixture's
    /// tests — booted on first use, so only classes that need it pay for it. Use a dedicated factory
    /// when a test moves the clock or swaps services.
    /// </summary>
    /// <param name="subject">The auth subject every request of the client carries.</param>
    /// <returns>The client.</returns>
    public HttpClient ClientFor(string subject = TestAuthHandler.TestUserId)
    {
        lock (_hostLock)
            _host ??= new DietPlannerWebApplicationFactory(ConnectionString, disposeAfterTest: false);

        var client = _host.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthHandler.UserHeader, subject);
        return client;
    }

    private McpTestHost? _mcp;

    /// <summary>
    /// An MCP-enabled host shared by the fixture's tests, booted on first use. Tests isolate through
    /// unique subjects; one that needs different MCP settings or services builds its own.
    /// </summary>
    internal McpTestHost Mcp => _mcp ??= new McpTestHost(ConnectionString, disposeAfterTest: false);

    /// <summary>Connection string of the database, handed to the application factory.</summary>
    public string ConnectionString { get; private set; } = "";

    /// <summary>Creates the database and prepares the schema; runs once per class (or collection).</summary>
    public async ValueTask InitializeAsync()
    {
        ConnectionString = await server.CreateDatabaseAsync("dietplanner");

        var options = new DbContextOptionsBuilder<DietPlannerDbContext>()
            .UseNpgsql(ConnectionString)
            .Options;

        await using var db = new DietPlannerDbContext(options);
        await db.Database.EnsureCreatedAsync();
    }

    /// <summary>Disposes the shared host, then drops the database.</summary>
    public async ValueTask DisposeAsync()
    {
        _mcp?.Dispose();
        if (_host is not null)
            await _host.DisposeAsync();
        await server.DropDatabaseAsync(ConnectionString);
    }
}
