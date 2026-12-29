namespace DietPlanner.IntegrationTests.Persistence;

using DietPlanner.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Shared.Testing.Postgres;

/// <summary>Upgrades schedules saved before their slots were ordered by time.</summary>
/// <param name="server">The PostgreSQL server of the test project.</param>
public sealed class MealSlotOrderMigrationTests(PostgresServer server)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Each schedule is ordered by time on its own, and slots at the same time keep their order.</summary>
    [Fact]
    public async Task Migrate_SlotsSavedInAnotherOrder_OrdersEachScheduleByTime()
    {
        string connectionString = await server.CreateDatabaseAsync("dietplanner", Ct);
        await using var db = new DietPlannerDbContext(
            new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(connectionString).Options);
        string[] migrations = [.. db.Database.GetMigrations()];
        int target = Array.FindIndex(migrations, m => m.EndsWith("_OrderMealSlotsByTime", StringComparison.Ordinal));
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(migrations[target - 1], Ct);
        Guid first = await ScheduleAsync(db, ("Breakfast", "07:00"), ("Dinner", "19:00"), ("Other", "10:30"), ("Snack", "10:30"));
        Guid second = await ScheduleAsync(db, ("Supper", "20:00"), ("Brunch", "11:00"));

        await migrator.MigrateAsync(migrations[target], Ct);

        (await SlotsAsync(db, first)).ShouldBe(["0 Breakfast", "1 Other", "2 Snack", "3 Dinner"]);
        (await SlotsAsync(db, second)).ShouldBe(["0 Brunch", "1 Supper"]);
    }

    private static async Task<Guid> ScheduleAsync(DietPlannerDbContext db, params (string Name, string Time)[] slots)
    {
        Guid config = Guid.CreateVersion7();
        await db.Database.ExecuteSqlAsync(
            $"INSERT INTO meal_schedule_configs (id, person_id, created_at) VALUES ({config}, {Guid.CreateVersion7()}, {DateTime.UnixEpoch})", Ct);
        // Ids run against the saved order, so ordering slots at the same time by id alone gives a wrong result.
        Guid[] ids = [.. slots.Select(_ => Guid.CreateVersion7()).OrderDescending()];
        foreach (var (position, slot) in slots.Index())
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO meal_slots (id, name, default_time, sort_order, meal_schedule_config_id)
                VALUES ({ids[position]}, {slot.Name}, {slot.Time}::time, {position}, {config})
                """, Ct);
        }

        return config;
    }

    private static Task<List<string>> SlotsAsync(DietPlannerDbContext db, Guid config)
        => db.Database.SqlQuery<string>($"""
            SELECT sort_order || ' ' || name AS "Value" FROM meal_slots WHERE meal_schedule_config_id = {config} ORDER BY sort_order
            """).ToListAsync(Ct);
}
