namespace Shared.Testing.Postgres;

using DotNet.Testcontainers.Builders;
using Npgsql;
using Testcontainers.PostgreSql;
using Xunit;

/// <summary>
/// One PostgreSQL container for a whole test project, registered as an assembly fixture. Each test class
/// gets databases of its own from <see cref="CreateDatabaseAsync"/>, so classes stay isolated and run in parallel.
/// </summary>
public sealed class PostgresServer : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container = BuildContainer();
    private int _databases;

    /// <summary>
    /// A container that counts as started once a client outside it can connect. A check inside the container
    /// is not enough: Docker in a virtual machine can publish the port many seconds after the server is ready.
    /// </summary>
    /// <param name="database">The database of its connection string. Tests that drop it need another one than the default.</param>
    /// <returns>The container, not started.</returns>
    public static PostgreSqlContainer BuildContainer(string database = "postgres")
        => new PostgreSqlBuilder("postgres:17-alpine")
            .WithDatabase(database)
            .WithUsername("test")
            .WithPassword("test")
            .WithCommand("-c", "max_connections=500")
            .WithWaitStrategy(Wait.ForUnixContainer().UntilDatabaseIsAvailable(
                NpgsqlFactory.Instance, wait => wait.WithTimeout(TimeSpan.FromMinutes(2))))
            .Build();

    /// <summary>Starts the server; runs once per test project.</summary>
    public async ValueTask InitializeAsync() => await _container.StartAsync();

    /// <summary>Creates an empty database.</summary>
    /// <param name="name">Start of its name; a number makes it unique.</param>
    /// <param name="ct">Cancellation.</param>
    /// <returns>The connection string of the new database.</returns>
    public async Task<string> CreateDatabaseAsync(string name, CancellationToken ct = default)
    {
        var database = $"{name}_{Interlocked.Increment(ref _databases)}";
        await ExecuteAsync($"CREATE DATABASE {database}", ct);
        return new NpgsqlConnectionStringBuilder(_container.GetConnectionString()) { Database = database }.ConnectionString;
    }

    /// <summary>Drops a database and closes the connections that pools still hold to it.</summary>
    /// <param name="connectionString">The connection string that <see cref="CreateDatabaseAsync"/> returned.</param>
    public Task DropDatabaseAsync(string connectionString)
        => ExecuteAsync($"DROP DATABASE IF EXISTS {new NpgsqlConnectionStringBuilder(connectionString).Database} WITH (FORCE)", CancellationToken.None);

    /// <summary>Stops and removes the container.</summary>
    public async ValueTask DisposeAsync() => await _container.DisposeAsync();

    private async Task ExecuteAsync(string sql, CancellationToken ct)
    {
        await using var connection = new NpgsqlConnection(_container.GetConnectionString());
        await connection.OpenAsync(ct);
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync(ct);
    }
}
