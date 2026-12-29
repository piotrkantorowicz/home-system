namespace Budget.IntegrationTests.Infrastructure;

using global::Budget.Infrastructure.Persistence;
using global::Household.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Shared.Testing.Postgres;

/// <summary>
/// Two databases per test class — one per module, since Budget resolves
/// the caller's household through Household Contracts — each migrated once. Classes therefore
/// run against isolated databases and may execute in parallel.
/// </summary>
/// <param name="server">The PostgreSQL server of the test project.</param>
public sealed class BudgetDatabaseFixture(PostgresServer server) : IAsyncLifetime
{
    /// <summary>Connection string of the Budget database.</summary>
    public string BudgetConnectionString { get; private set; } = "";

    /// <summary>Connection string of the Household database.</summary>
    public string HouseholdConnectionString { get; private set; } = "";

    private BudgetApiFactory? _factory;

    /// <summary>
    /// The host shared by the class's tests, booted on first use; tests act as different users through
    /// per-client headers. A class that mutates host state (e.g. the fake NBP client) builds its own.
    /// </summary>
    public BudgetApiFactory Factory => _factory ??= new BudgetApiFactory(this);

    private BudgetMcpHost? _mcp;

    /// <summary>The MCP-enabled host shared by the class's tests, built on <see cref="Factory"/> on first use.</summary>
    internal BudgetMcpHost Mcp => _mcp ??= new BudgetMcpHost(Factory);

    /// <summary>Creates both databases and applies both modules' EF migrations; runs once per test class.</summary>
    public async ValueTask InitializeAsync()
    {
        BudgetConnectionString = await server.CreateDatabaseAsync("budget");
        HouseholdConnectionString = await server.CreateDatabaseAsync("household");

        await using var budget = new BudgetDbContext(
            new DbContextOptionsBuilder<BudgetDbContext>().UseNpgsql(BudgetConnectionString).Options);
        await budget.Database.MigrateAsync();

        await using var household = new HouseholdDbContext(
            new DbContextOptionsBuilder<HouseholdDbContext>().UseNpgsql(HouseholdConnectionString).Options);
        await household.Database.MigrateAsync();
    }

    /// <summary>Disposes the shared host, then drops both databases.</summary>
    public async ValueTask DisposeAsync()
    {
        _mcp?.Dispose();
        if (_factory is not null)
            await _factory.DisposeAsync();
        await server.DropDatabaseAsync(BudgetConnectionString);
        await server.DropDatabaseAsync(HouseholdConnectionString);
    }
}
