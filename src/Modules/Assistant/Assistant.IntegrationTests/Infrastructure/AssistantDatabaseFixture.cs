namespace Assistant.IntegrationTests.Infrastructure;

using Budget.Infrastructure;
using Household.Infrastructure;
using Investments.Infrastructure;
using Microsoft.Extensions.Logging.Abstractions;
using Shared.Testing.Postgres;

/// <summary>
/// The databases behind the tools these tests drive: Investments (wallets), Budget (expenses) and
/// Household (who the caller is and what they may see), one database each per test class.
/// They are migrated through the modules' own migration entry points before the first test.
/// </summary>
/// <param name="server">The PostgreSQL server of the test project.</param>
public sealed class AssistantDatabaseFixture(PostgresServer server) : IAsyncLifetime
{
    /// <summary>Connection string of the Investments database.</summary>
    public string InvestmentsConnectionString { get; private set; } = "";

    /// <summary>Connection string of the Budget database.</summary>
    public string BudgetConnectionString { get; private set; } = "";

    /// <summary>Connection string of the Household database.</summary>
    public string HouseholdConnectionString { get; private set; } = "";

    /// <summary>Creates and migrates the databases.</summary>
    public async ValueTask InitializeAsync()
    {
        InvestmentsConnectionString = await server.CreateDatabaseAsync("investments");
        BudgetConnectionString = await server.CreateDatabaseAsync("budget");
        HouseholdConnectionString = await server.CreateDatabaseAsync("household");

        await using var host = new AssistantApiFactory(this);
        await host.Services.MigrateHouseholdDatabaseAsync(NullLogger.Instance, CancellationToken.None);
        await host.Services.MigrateInvestmentsDatabaseAsync(NullLogger.Instance, CancellationToken.None);
        await host.Services.MigrateBudgetDatabaseAsync(NullLogger.Instance, CancellationToken.None);
    }

    /// <summary>Drops the databases.</summary>
    public async ValueTask DisposeAsync()
    {
        await server.DropDatabaseAsync(InvestmentsConnectionString);
        await server.DropDatabaseAsync(BudgetConnectionString);
        await server.DropDatabaseAsync(HouseholdConnectionString);
    }
}
