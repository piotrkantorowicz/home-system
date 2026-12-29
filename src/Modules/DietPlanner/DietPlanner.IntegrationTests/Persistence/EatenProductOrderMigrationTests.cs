namespace DietPlanner.IntegrationTests.Persistence;

using DietPlanner.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Shared.Testing.Postgres;

/// <summary>Upgrades eaten products saved before their order was stored.</summary>
/// <param name="server">The PostgreSQL server of the test project.</param>
public sealed class EatenProductOrderMigrationTests(PostgresServer server)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>The products of each meal are numbered from zero on their own, in the order of their ids.</summary>
    [Fact]
    public async Task Migrate_ProductsWithoutPosition_NumbersThemWithinTheirMeal()
    {
        string connectionString = await server.CreateDatabaseAsync("dietplanner", Ct);
        await using var db = new DietPlannerDbContext(
            new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(connectionString).Options);
        string[] migrations = [.. db.Database.GetMigrations()];
        int target = Array.FindIndex(migrations, m => m.EndsWith("_KeepEatenProductOrder", StringComparison.Ordinal));
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(migrations[target - 1], Ct);
        // The rows need no meal or product here: foreign keys are off for this one connection.
        await db.Database.OpenConnectionAsync(Ct);
        await db.Database.ExecuteSqlAsync($"SET session_replication_role = replica", Ct);
        Guid first = await MealAsync(db, "c", "a", "b");
        Guid second = await MealAsync(db, "e", "d");

        await migrator.MigrateAsync(migrations[target], Ct);

        (await LinesAsync(db, first)).ShouldBe(["0 a", "1 b", "2 c"]);
        (await LinesAsync(db, second)).ShouldBe(["0 d", "1 e"]);
    }

    /// <summary>Saves one line per letter; the letter is the unit, and its id sorts like the letter.</summary>
    private static async Task<Guid> MealAsync(DietPlannerDbContext db, params string[] letters)
    {
        Guid meal = Guid.CreateVersion7();
        foreach (string letter in letters)
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO meal_entry_actual_products (id, meal_entry_id, product_id, amount, unit)
                VALUES ({Guid.Parse($"{letter}0000000-0000-7000-8000-000000000000")}, {meal}, {Guid.CreateVersion7()}, 1, {letter})
                """, Ct);
        }

        return meal;
    }

    private static Task<List<string>> LinesAsync(DietPlannerDbContext db, Guid meal)
        => db.Database.SqlQuery<string>($"""
            SELECT position || ' ' || unit AS "Value" FROM meal_entry_actual_products WHERE meal_entry_id = {meal} ORDER BY position
            """).ToListAsync(Ct);
}
