using Shared.Testing.Postgres;

// One PostgreSQL server for the project; the class fixtures take their databases from it.
[assembly: AssemblyFixture(typeof(PostgresServer))]
