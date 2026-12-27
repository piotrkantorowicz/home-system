namespace Assistant.IntegrationTests.Infrastructure;

using Budget.Infrastructure;
using Household.Infrastructure;
using Investments.Infrastructure;
using Microsoft.Extensions.Logging.Abstractions;
using Testcontainers.PostgreSql;

/// <summary>
/// The databases behind the tools these tests drive: Investments (wallets), Budget (expenses) and
/// Household (who the caller is and what they may see), one container each per test class.
/// They are migrated through the modules' own migration entry points before the first test.
/// </summary>
public sealed class AssistantDatabaseFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _investments = Build("investments_test");
    private readonly PostgreSqlContainer _budget = Build("budget_test");
    private readonly PostgreSqlContainer _household = Build("household_test");

    /// <summary>Connection string of the Investments database.</summary>
    public string InvestmentsConnectionString => _investments.GetConnectionString();

    /// <summary>Connection string of the Budget database.</summary>
    public string BudgetConnectionString => _budget.GetConnectionString();

    /// <summary>Connection string of the Household database.</summary>
    public string HouseholdConnectionString => _household.GetConnectionString();

    /// <summary>Starts the containers and migrates the databases.</summary>
    public async ValueTask InitializeAsync()
    {
        await Task.WhenAll(_investments.StartAsync(), _budget.StartAsync(), _household.StartAsync());

        await using var host = new AssistantApiFactory(this);
        await host.Services.MigrateHouseholdDatabaseAsync(NullLogger.Instance, CancellationToken.None);
        await host.Services.MigrateInvestmentsDatabaseAsync(NullLogger.Instance, CancellationToken.None);
        await host.Services.MigrateBudgetDatabaseAsync(NullLogger.Instance, CancellationToken.None);
    }

    /// <summary>Stops and removes the containers.</summary>
    public async ValueTask DisposeAsync()
    {
        await _investments.DisposeAsync();
        await _budget.DisposeAsync();
        await _household.DisposeAsync();
    }

    private static PostgreSqlContainer Build(string database)
        => new PostgreSqlBuilder("postgres:17-alpine")
            .WithDatabase(database)
            .WithUsername("test")
            .WithPassword("test")
            .Build();
}
