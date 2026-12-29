namespace DietPlanner.IntegrationTests.Infrastructure;

using DietPlanner.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Shared.Testing.Postgres;
using Testcontainers.PostgreSql;

/// <summary>A PostgreSQL container of its own for a class that restarts it, which the shared server would not survive.</summary>
public sealed class RestartableDatabaseFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container = PostgresServer.BuildContainer();

    /// <summary>Connection string of the running container; a restart can change its port.</summary>
    public string ConnectionString => _container.GetConnectionString();

    /// <summary>Restarts PostgreSQL while retaining its data for persistence checks.</summary>
    /// <param name="ct">Cancellation.</param>
    public async Task RestartAsync(CancellationToken ct)
    {
        await _container.StopAsync(ct);
        await _container.StartAsync(ct);
    }

    /// <summary>Starts the container and prepares the schema.</summary>
    public async ValueTask InitializeAsync()
    {
        await _container.StartAsync();

        await using var db = new DietPlannerDbContext(
            new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(ConnectionString).Options);
        await db.Database.EnsureCreatedAsync();
    }

    /// <summary>Stops and removes the container.</summary>
    public async ValueTask DisposeAsync() => await _container.DisposeAsync();
}
