namespace Household.IntegrationTests.Persistence;

using Household.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Shared.Testing.Postgres;

/// <summary>
/// #1258 — upgrades a database with managed people who are in no household but still have an address. It uses SQL only:
/// the current model may have columns that the schema of this migration does not.
/// </summary>
/// <param name="server">The PostgreSQL server of the test project.</param>
public sealed class ClearLeftoverAddressesMigrationTests(PostgresServer server)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Only managed people without a household lose their address and a waiting takeover request.</summary>
    [Fact]
    public async Task Migrate_ClearsTheAddressOnlyOfManagedPeopleWithoutAHousehold()
    {
        string connectionString = await server.CreateDatabaseAsync("household", Ct);
        await using var db = new HouseholdDbContext(
            new DbContextOptionsBuilder<HouseholdDbContext>().UseNpgsql(connectionString).Options);
        string[] migrations = [.. db.Database.GetMigrations()];
        int target = Array.FindIndex(migrations, m => m.EndsWith("_ClearLeftoverAddresses", StringComparison.Ordinal));
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(migrations[target - 1], Ct);
        Guid owner = await PersonAsync(db, "Owner", "owner@x.com", managed: false);
        Guid account = await PersonAsync(db, "Account", "early@x.com", managed: false);
        Guid member = await PersonAsync(db, "Member", "member@x.com", managed: true);
        Guid waitingMember = await PersonAsync(db, "Waiting member", "early@x.com", managed: true, account);
        await PersonAsync(db, "Gone", "gone@x.com", managed: true);
        await PersonAsync(db, "Waiting gone", "early@x.com", managed: true, account);
        await HouseholdAsync(db, (owner, "Owner"), (member, "Child"), (waitingMember, "Child"));

        await migrator.MigrateAsync(migrations[target], Ct);

        (await PeopleAsync(db)).ShouldBe(
        [
            "Account: early@x.com, -",
            "Gone: -, -",
            "Member: member@x.com, -",
            "Owner: owner@x.com, -",
            "Waiting gone: -, -",
            "Waiting member: early@x.com, waits",
        ]);
    }

    private static async Task<Guid> PersonAsync(HouseholdDbContext db, string name, string email, bool managed, Guid? takeoverAccount = null)
    {
        Guid id = Guid.CreateVersion7();
        string? subject = managed ? null : $"auth|{name}";
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO persons (id, auth_subject, display_name, email, is_managed, has_joined_household, takeover_account_id, created_at)
            VALUES ({id}, {subject}, {name}, {email}, {managed}, {managed}, {takeoverAccount}, {DateTime.UnixEpoch})
            """, Ct);
        return id;
    }

    private static async Task HouseholdAsync(HouseholdDbContext db, params (Guid PersonId, string Role)[] members)
    {
        Guid household = Guid.CreateVersion7();
        await db.Database.ExecuteSqlAsync(
            $"INSERT INTO households (id, name, created_at) VALUES ({household}, 'Home', {DateTime.UnixEpoch})", Ct);
        foreach (var (personId, role) in members)
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO household_members (id, household_id, person_id, role, joined_at)
                VALUES ({Guid.CreateVersion7()}, {household}, {personId}, {role}, {DateTime.UnixEpoch})
                """, Ct);
        }
    }

    private static Task<List<string>> PeopleAsync(HouseholdDbContext db)
        => db.Database.SqlQuery<string>($"""
            SELECT display_name || ': ' || coalesce(email, '-') || ', ' || CASE WHEN takeover_account_id IS NULL THEN '-' ELSE 'waits' END AS "Value"
            FROM persons ORDER BY display_name COLLATE "C"
            """).ToListAsync(Ct);
}
