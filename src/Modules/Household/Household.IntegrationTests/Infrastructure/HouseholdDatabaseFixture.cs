namespace Household.IntegrationTests.Infrastructure;

using global::Household.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Shared.Testing.Postgres;

/// <summary>
/// A database per test class: every Household integration test class declares
/// <c>IClassFixture&lt;HouseholdDatabaseFixture&gt;</c>, so xUnit creates one fixture — one database,
/// migrated once — per class and shares it only among that class's tests. Classes therefore run
/// against isolated databases and may execute in parallel; each boots its own
/// <see cref="HouseholdApiFactory"/> against its fixture.
/// </summary>
/// <param name="server">The PostgreSQL server of the test project.</param>
public sealed class HouseholdDatabaseFixture(PostgresServer server) : IAsyncLifetime
{
    /// <summary>Connection string of the database, handed to the application factory.</summary>
    public string ConnectionString { get; private set; } = "";

    /// <summary>Creates the database and applies the EF migrations; runs once per test class.</summary>
    public async ValueTask InitializeAsync()
    {
        ConnectionString = await server.CreateDatabaseAsync("household");

        var options = new DbContextOptionsBuilder<HouseholdDbContext>()
            .UseNpgsql(ConnectionString)
            .Options;

        await using var db = new HouseholdDbContext(options);
        await db.Database.MigrateAsync();
    }

    /// <summary>Drops the database.</summary>
    public async ValueTask DisposeAsync() => await server.DropDatabaseAsync(ConnectionString);
}
