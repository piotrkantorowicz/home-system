namespace Household.IntegrationTests.Persistence;

using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;
using Household.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Testcontainers.PostgreSql;
using HouseholdAggregate = Household.Domain.Aggregates.Household;

/// <summary>#1258 — upgrades a database with managed people who are in no household but still have an address.</summary>
public sealed class ClearLeftoverAddressesMigrationTests
{
    private static readonly DateTime Now = new(2026, 12, 27, 12, 0, 0, DateTimeKind.Utc);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Only managed people without a household lose their address and a waiting takeover request.</summary>
    [Fact]
    public async Task Migrate_ClearsTheAddressOnlyOfManagedPeopleWithoutAHousehold()
    {
        await using var postgres = new PostgreSqlBuilder("postgres:17-alpine").Build();
        await postgres.StartAsync(Ct);
        await using var db = Db(postgres);
        string[] migrations = [.. db.Database.GetMigrations()];
        int target = Array.FindIndex(migrations, m => m.EndsWith("_ClearLeftoverAddresses", StringComparison.Ordinal));
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(migrations[target - 1], Ct);
        var owner = Account("owner@x.com");
        var accountWithoutHousehold = Account("early@x.com");
        var member = Person.CreateManaged(PersonId.New(), "Member", PersonEmail.Create("member@x.com"), Now);
        var waitingMember = Person.CreateManaged(PersonId.New(), "Waiting member", null, Now);
        waitingMember.MarkPendingAccountLink(PersonEmail.Create("early@x.com"), Now, accountWithoutHousehold);
        var gone = Person.CreateManaged(PersonId.New(), "Gone", PersonEmail.Create("gone@x.com"), Now);
        var waitingGone = Person.CreateManaged(PersonId.New(), "Waiting gone", null, Now);
        waitingGone.MarkPendingAccountLink(PersonEmail.Create("early@x.com"), Now, accountWithoutHousehold);
        var household = HouseholdAggregate.Create(HouseholdId.New(), "Home", owner.Id, Now);
        household.AddMember(member.Id, HouseholdRole.Child, Now);
        household.AddMember(waitingMember.Id, HouseholdRole.Child, Now);
        db.Persons.AddRange(owner, accountWithoutHousehold, member, waitingMember, gone, waitingGone);
        db.Households.Add(household);
        await db.SaveChangesAsync(Ct);

        await migrator.MigrateAsync(migrations[target], Ct);

        await using var after = Db(postgres);
        var people = await after.Persons.ToDictionaryAsync(p => p.Id, p => (Email: p.Email?.Value, p.TakeoverAccountId), Ct);
        people[owner.Id].ShouldBe(("owner@x.com", null));
        people[accountWithoutHousehold.Id].ShouldBe(("early@x.com", null));
        people[member.Id].ShouldBe(("member@x.com", null));
        people[waitingMember.Id].ShouldBe(("early@x.com", accountWithoutHousehold.Id));
        people[gone.Id].ShouldBe((null, null));
        people[waitingGone.Id].ShouldBe((null, null));
    }

    private static HouseholdDbContext Db(PostgreSqlContainer postgres)
        => new(new DbContextOptionsBuilder<HouseholdDbContext>().UseNpgsql(postgres.GetConnectionString()).Options);

    private static Person Account(string email)
        => Person.RegisterFromLogin(PersonId.New(), $"auth|{email}", "Account", PersonEmail.Create(email), null, Now);
}
