# Backend — Testing Standards

> The general rules for unit and integration tests are in the plugin skill `backend:backend-conventions`. This page holds what is
> specific to this repo.
>
> **Stack:** xUnit v3, Shouldly, NSubstitute, Testcontainers.PostgreSql, `FakeTimeProvider`.

## Test Project Layout

Tests are **co-located with the module**, one unit and one integration project each:

```
src/Modules/Household/
  Household.UnitTests/
    Domain/                     HouseholdTests.cs, HouseholdMemberTests.cs, …
    Application/                CreateHouseholdCommandHandlerTests.cs, …
      EventHandlers/
    Builders/                   HouseholdBuilder.cs
  Household.IntegrationTests/
    Api/                        HouseholdEndpointsTests.cs  (HTTP → handler → real DB)
    Persistence/                repository round-trips
    Fixtures/                   HouseholdWebApplicationFactory.cs
src/Shared/
  Shared.Messaging.Tests/       unit tests for the bus / outbox / decorators
  Shared.Messaging.IntegrationTests/
src/Apis/
  HomeSystem.ArchitectureTests/ architecture rules over every module (NetArchTest)
```

Every `*Tests.csproj` under `src/` is picked up by `dotnet test --solution HomeSystem.slnx` in CI and by
`scripts/verify.sh` for the touched module.

## Architecture Tests

`HomeSystem.ArchitectureTests` references the host, so every `{Module}.{Layer}` assembly is in its
output folder; modules are discovered from those names, so a new module is covered without edits.
They enforce: modules reach each other only through `Contracts`; `Domain` depends on no outer
layer and no EF / Dapper / Npgsql; `Application` depends on no `Infrastructure` / `Api` / `Mcp`;
concrete classes are `sealed` (EF migrations exempt); `Api` / `Mcp` / host types never depend on
`ICommandHandler` / `IQueryHandler`. A failure lists `Type → forbidden dependency`.

## Unit Tests

- Domain tests pass a fixed `DateTimeOffset` as `now`. Handler tests inject `FakeTimeProvider`.
- Handler tests fake the repositories, the module's unit of work, `IIntegrationEventBus` and external services, nothing else.
- Pass `TestContext.Current.CancellationToken` to the code under test.
- Namespaces mirror the module: `Household.UnitTests.Domain`.

## Integration Tests — API

Full vertical slice: HTTP request → endpoint → dispatcher → handler → real PostgreSQL → response.

```csharp
public sealed class HouseholdEndpointsTests(HouseholdWebApplicationFactory factory)
    : IClassFixture<HouseholdWebApplicationFactory>
{
    private readonly HttpClient _client = factory.CreateClientFor("sub-owner");

    [Fact]
    public async Task POST_Households_WithValidRequest_Returns201()
    {
        var response = await _client.PostAsJsonAsync("/api/households", new CreateHouseholdRequest("Home"));

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        response.Headers.Location.ShouldNotBeNull();
    }

    [Fact]
    public async Task GET_MyHousehold_WhenNone_Returns404()
    {
        var response = await factory.CreateClientFor("sub-nobody").GetAsync("/api/households/me");

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }
}
```

```csharp
public sealed class HouseholdWebApplicationFactory(PostgresServer server) : WebApplicationFactory<Program>, IAsyncLifetime
{
    private string _connectionString = "";
    public FakeTimeProvider Clock { get; } = new(new DateTimeOffset(2026, 9, 12, 10, 0, 0, TimeSpan.Zero));

    public async ValueTask InitializeAsync() => _connectionString = await server.CreateDatabaseAsync("household");
    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        await server.DropDatabaseAsync(_connectionString);
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<DbContextOptions<HouseholdDbContext>>();
            services.AddDbContext<HouseholdDbContext>(o => o.UseNpgsql(_connectionString));
            services.RemoveAll<TimeProvider>();
            services.AddSingleton<TimeProvider>(Clock);
            services.AddTestAuthentication();          // header-driven ClaimsPrincipal, no Authentik
        });
    }
}
```

### Integration test rules

- Never fake the dispatcher, and never assert on log output.
- Auth: a test authentication handler reads the subject from a header, and `factory.CreateClientFor(...)` gives a client for it.
- Truncate the tables in the fixture when a test needs an empty world.
- A test project has **one PostgreSQL container**: `PostgresServer` (`Shared.Testing.Postgres`), registered with
  `[assembly: AssemblyFixture(typeof(PostgresServer))]`. Each class fixture creates its databases there and drops them, so
  classes stay isolated and run in parallel. Cross-module tests (e.g. shopping list + household) use **one database per module**.
- A query on server-wide views (`pg_stat_activity`, `pg_locks`) filters by `current_database()`: other classes use the same server.
- A test that restarts PostgreSQL gets a container of its own. Build every PostgreSQL container with
  `PostgresServer.BuildContainer()`: it waits until the port can be reached from outside the container, which a check inside
  it does not prove.
- Locally, `WebApplicationFactory` opens file watchers; `scripts/verify.sh` sets
  `DOTNET_USE_POLLING_FILE_WATCHER=1` so the inotify limit is not hit.

## Test Data Builders

```csharp
internal sealed class HouseholdBuilder
{
    private HouseholdId _id = HouseholdId.New();
    private string _name = "Home";
    private PersonId _owner = PersonId.New();
    private DateTimeOffset _now = new(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);

    public HouseholdBuilder WithId(HouseholdId id) { _id = id; return this; }
    public HouseholdBuilder WithName(string name) { _name = name; return this; }
    public HouseholdBuilder WithOwner(PersonId owner) { _owner = owner; return this; }
    public HouseholdBuilder At(DateTimeOffset now) { _now = now; return this; }

    public Household Build() => Household.Create(_id, _name, _owner, _now);
}
```

Builders live in `<Module>.UnitTests/Builders/` and are shared with the integration project
via `InternalsVisibleTo` or a linked file — never duplicated.

A worker with a `RunOnceAsync` is tested by calling that method.
