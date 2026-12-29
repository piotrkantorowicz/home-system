namespace DietPlanner.IntegrationTests.Persistence;

using System.Net.Http.Json;
using DietPlanner.Application.Nutrition;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.ValueObjects;
using DietPlanner.Infrastructure;
using DietPlanner.Infrastructure.Persistence;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Logging.Abstractions;
using Shared.Testing.Postgres;

/// <summary>Upgrades a database from before the figures of eaten meals were kept, through the real <c>migrate</c> path.</summary>
/// <param name="server">The PostgreSQL server of the test project.</param>
public sealed class EatenNutritionBackfillTests(PostgresServer server)
{
    private const string Subject = "backfill-user";

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>
    /// Eaten meals written before the migration read the same with calculated and with stored figures, for every kind of
    /// unit, deleted products and unknown values; afterwards product edits do not change them. Only what was planned instead
    /// of a modified meal follows the edit. A planned meal gets none, and a meal the old version marks as eaten later reads
    /// live until the next run.
    /// </summary>
    [Fact]
    public async Task Migrate_EatenMealsFromBefore_KeepTheFiguresTheyShowed()
    {
        string connectionString = await server.CreateDatabaseAsync("dietplanner", Ct);
        await using var db = Context(connectionString);
        string[] migrations = [.. db.Database.GetMigrations()];
        int target = Array.FindIndex(migrations, m => m.EndsWith("_KeepEatenMealNutrition", StringComparison.Ordinal));
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(migrations[target - 1], Ct);
        var (slot, recipe, oil) = await SeedLibraryAsync(db);
        Guid done = await OldVersionMealAsync(db, slot, recipe, "Done", 2m);
        Guid modified = await OldVersionMealAsync(db, slot, recipe, "Modified", 1.25m, recipe, (oil, 1.333m, "tbsp"));
        Guid productsOnly = await OldVersionMealAsync(db, slot, recipe, "Modified", 4m, null, (oil, 3m, "piece"));
        Guid planned = await OldVersionMealAsync(db, slot, recipe, "Planned", 1m);

        // The app needs the newest schema; the figures are filled in later, by its own start.
        await db.Database.MigrateAsync(Ct);
        var factory = new DietPlannerWebApplicationFactory(connectionString, Subject);
        var client = factory.CreateClient();
        var calculated = await ReadAsync(client);
        (await factory.Services.MigrateDietPlannerDatabaseAsync(NullLogger.Instance, Ct)).ShouldBeTrue();
        Guid late = await OldVersionMealAsync(db, slot, recipe, "Done", 2m);
        var stored = await ReadAsync(client);
        await db.Database.ExecuteSqlAsync($"UPDATE products SET calories_per_100g = calories_per_100g * 2, density_grams_per_ml = 2", Ct);
        var afterEdit = await ReadAsync(client);

        // 200 g oats at 389.7, 2 tbsp oil at 0.92 g/ml, 2 pieces without a weight (100 g each), 0.1 kg without known values,
        // 30 of a unit nobody knows (read as grams): 1141.47 kcal for three servings.
        calculated[done].Calories.ShouldBe(761m);
        calculated[productsOnly].Calories.ShouldBe(2652m);
        foreach (Guid id in new[] { done, modified, productsOnly })
        {
            stored[id].ShouldBeEquivalentTo(calculated[id]);
        }

        afterEdit[done].ShouldBeEquivalentTo(calculated[done]);
        foreach (Guid id in new[] { modified, productsOnly })
        {
            // The planned figure of a modified meal is not stored, so it is calculated from the recipe as it is now.
            afterEdit[id].PlannedCalories.ShouldBeGreaterThan(calculated[id].PlannedCalories);
            (afterEdit[id] with { PlannedCalories = calculated[id].PlannedCalories }).ShouldBeEquivalentTo(calculated[id]);
        }

        (await db.MealEntries.AsNoTracking().Where(e => e.EatenNutrition != null).Select(e => e.Id).ToListAsync(Ct))
            .Select(id => id.Value).ShouldBe([done, modified, productsOnly], ignoreOrder: true);
        afterEdit[planned].Calories.ShouldNotBe(calculated[planned].Calories);
        stored[late].Calories.ShouldBe(calculated[done].Calories);
        afterEdit[late].Calories.ShouldNotBe(stored[late].Calories);

        (await factory.Services.MigrateDietPlannerDatabaseAsync(NullLogger.Instance, Ct)).ShouldBeTrue();
        await db.Database.ExecuteSqlAsync($"UPDATE products SET calories_per_100g = 1", Ct);
        var afterSecondRun = await ReadAsync(client);
        afterSecondRun[done].ShouldBeEquivalentTo(calculated[done]);
        afterSecondRun[late].ShouldBeEquivalentTo(afterEdit[late]);
    }

    /// <summary>More meals than fit in one batch all get figures.</summary>
    [Fact]
    public async Task Run_WithSeveralBatches_FillsEveryMeal()
    {
        string connectionString = await server.CreateDatabaseAsync("dietplanner", Ct);
        await using var db = Context(connectionString);
        await db.Database.MigrateAsync(Ct);
        var (slot, recipe, _) = await SeedLibraryAsync(db);
        for (int i = 0; i < 5; i++)
            await OldVersionMealAsync(db, slot, recipe, "Done", 1m);

        await new EatenNutritionBackfill(db, new MealNutritionService(db), NullLogger<EatenNutritionBackfill>.Instance) { BatchSize = 2 }.RunAsync(Ct);

        (await db.MealEntries.AsNoTracking().CountAsync(e => e.EatenNutrition != null, Ct)).ShouldBe(5);
    }

    /// <summary>A meal whose figures cannot be calculated gets none; the others in its batch and the next ones do.</summary>
    [Fact]
    public async Task Run_WithFiguresOutOfRange_SkipsOnlyThatMeal()
    {
        string connectionString = await server.CreateDatabaseAsync("dietplanner", Ct);
        await using var db = Context(connectionString);
        await db.Database.MigrateAsync(Ct);
        var (slot, recipe, _) = await SeedLibraryAsync(db);
        var huge = Product.Create(ProductId.New(), "Huge", new(1m, decimal.MaxValue, 1m, 1m, 1m), "g", null, null, Subject, DateTime.UnixEpoch);
        db.Products.Add(huge);
        await db.SaveChangesAsync(Ct);
        Guid before = await OldVersionMealAsync(db, slot, recipe, "Done", 1m);
        Guid skipped = await OldVersionMealAsync(db, slot, recipe, "Modified", 1m, null, (huge.Id, 1000m, "g"));
        Guid after = await OldVersionMealAsync(db, slot, recipe, "Done", 1m);

        await new EatenNutritionBackfill(db, new MealNutritionService(db), NullLogger<EatenNutritionBackfill>.Instance) { BatchSize = 2 }.RunAsync(Ct);

        var filled = await db.MealEntries.AsNoTracking().Where(e => e.EatenNutrition != null).Select(e => e.Id).ToListAsync(Ct);
        filled.Select(id => id.Value).ShouldBe([before, after], ignoreOrder: true);
        filled.ShouldNotContain(MealEntryId.From(skipped));
    }

    /// <summary>
    /// Meals the old version deletes, edits or resets during the run do not fail it: they are gone, get the figures of the
    /// edit, or get none.
    /// </summary>
    [Fact]
    public async Task Run_WhileMealsChange_UsesTheirNewState()
    {
        string connectionString = await server.CreateDatabaseAsync("dietplanner", Ct);
        await using var db = Context(connectionString);
        await db.Database.MigrateAsync(Ct);
        var (slot, recipe, oil) = await SeedLibraryAsync(db);
        Guid deleted = await OldVersionMealAsync(db, slot, recipe, "Done", 1m);
        Guid edited = await OldVersionMealAsync(db, slot, recipe, "Modified", 1m, null, (oil, 10m, "g"));
        Guid reset = await OldVersionMealAsync(db, slot, recipe, "Done", 1m);
        await using var other = Context(connectionString);
        await using var change = await other.Database.BeginTransactionAsync(Ct);
        await other.Database.ExecuteSqlAsync($"DELETE FROM meal_entries WHERE id = {deleted}", Ct);
        await other.Database.ExecuteSqlAsync($"UPDATE meal_entries SET notes = 'edited' WHERE id = {edited}", Ct);
        await other.Database.ExecuteSqlAsync($"UPDATE meal_entry_actual_products SET amount = 100 WHERE meal_entry_id = {edited}", Ct);
        await other.Database.ExecuteSqlAsync($"UPDATE meal_entries SET status = 'Planned' WHERE id = {reset}", Ct);

        await using var running = Context(connectionString);
        Task run = new EatenNutritionBackfill(running, new MealNutritionService(running), NullLogger<EatenNutritionBackfill>.Instance).RunAsync(Ct);
        await WaitForBlockedSessionAsync(db, run);
        await change.CommitAsync(Ct);
        await run;

        var meals = await db.MealEntries.AsNoTracking().ToListAsync(Ct);
        meals.Select(m => m.Id.Value).ShouldBe([edited, reset], ignoreOrder: true);
        meals.Single(m => m.Id.Value == edited).EatenNutrition.ShouldNotBeNull().Calories.ShouldBe(884m);
        meals.Single(m => m.Id.Value == reset).EatenNutrition.ShouldBeNull();
    }

    private static DietPlannerDbContext Context(string connectionString)
        => new(new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(connectionString).Options);

    // The run must reach the locked rows before the other transaction commits.
    private static async Task WaitForBlockedSessionAsync(DietPlannerDbContext db, Task run)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(Ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(30));
        while (!run.IsCompleted
            && await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'").SingleAsync(deadline.Token) == 0)
        {
            await Task.Yield();
        }
    }

    private static async Task<(MealSlotId Slot, RecipeId Recipe, ProductId Oil)> SeedLibraryAsync(DietPlannerDbContext db)
    {
        DateTime now = DateTime.UnixEpoch;
        Product Create(string name, NutritionPer100g nutrition, decimal? density = null)
            => Product.Create(ProductId.New(), name, nutrition, "g", density, null, Subject, now);

        var oats = Create("Oats", new(389.7m, 16.9m, 66.3m, 6.9m, 10.6m));
        var oil = Create("Oil", new(884m, null, 0m, 100m, null), density: 0.92m);
        var egg = Create("Egg", new(52m, 13m, 1.1m, 9.5m, 0m));
        var unknown = Create("Unknown", new(null, null, null, null, null));
        var odd = Create("Odd", new(58.5m, 1.3m, 2.7m, 0.3m, 0.7m));
        egg.SoftDelete(now);
        db.Products.AddRange(oats, oil, egg, unknown, odd);
        var recipe = Recipe.Create(RecipeId.New(), "Everything", null, null, 3, null, Subject, now);
        recipe.AddIngredient(RecipeIngredientId.New(), oats.Id, 200m, "g");
        recipe.AddIngredient(RecipeIngredientId.New(), oil.Id, 2m, "tbsp");
        recipe.AddIngredient(RecipeIngredientId.New(), egg.Id, 2m, "piece");
        recipe.AddIngredient(RecipeIngredientId.New(), unknown.Id, 0.1m, "kg");
        recipe.AddIngredient(RecipeIngredientId.New(), odd.Id, 30m, "szklanka");
        db.Recipes.Add(recipe);
        var schedule = MealScheduleConfig.Create(MealScheduleConfigId.New(), TestAuthHandler.PersonIdFor(Subject),
            [("Lunch", new TimeOnly(12, 0))], now);
        db.MealScheduleConfigs.Add(schedule);
        await db.SaveChangesAsync(Ct);
        db.ChangeTracker.Clear();
        return (schedule.Slots.First().Id, recipe.Id, oil.Id);
    }

    // Raw SQL with the old columns only: what the previous app version writes, before and after the migration.
    private static async Task<Guid> OldVersionMealAsync(
        DietPlannerDbContext db, MealSlotId slot, RecipeId recipe, string status, decimal servings,
        RecipeId? actualRecipe = null, (ProductId Id, decimal Amount, string Unit)? product = null)
    {
        Guid id = Guid.CreateVersion7();
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO meal_entries (id, person_id, date, meal_slot_id, recipe_id, servings, created_at, status, actual_recipe_id)
            VALUES ({id}, {TestAuthHandler.PersonIdFor(Subject)}, {TestClock.Today}, {slot.Value}, {recipe.Value}, {servings},
                    {DateTime.UnixEpoch}, {status}, {actualRecipe?.Value})
            """, Ct);
        if (product is { } p)
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO meal_entry_actual_products (id, meal_entry_id, product_id, amount, unit)
                VALUES ({Guid.CreateVersion7()}, {id}, {p.Id.Value}, {p.Amount}, {p.Unit})
                """, Ct);
        }

        return id;
    }

    private static async Task<Dictionary<Guid, MealEntryDto>> ReadAsync(HttpClient client)
        => (await client.GetFromJsonAsync<List<MealEntryDto>>(
            $"/api/v1/meals?from={TestClock.Today:yyyy-MM-dd}&to={TestClock.Today:yyyy-MM-dd}", Ct))!.ToDictionary(m => m.Id);
}
