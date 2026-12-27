namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Commands.PreviewImport;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetShoppingList;
using DietPlanner.Application.Queries.SearchProducts;
using DietPlanner.Application.Queries.SearchRecipes;
using DietPlanner.Infrastructure.Persistence;
using DietPlanner.Infrastructure.Persistence.Repositories;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;

/// <summary>#971 — product and recipe names sort in Polish alphabetical order, and search ignores case and accents.</summary>
public sealed class PolishNamesTests : IClassFixture<DatabaseFixture>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static readonly string[] Alphabetical =
        ["Cukier", "Ćma", "Dynia", "Lody", "Łosoś", "Mak", "Oliwa", "Ósemka", "Seler", "Śledź", "Zupa", "Źródło", "Żurek"];

    private readonly DatabaseFixture _db;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="db">The shared database container fixture.</param>
    public PolishNamesTests(DatabaseFixture db) => _db = db;

    private HttpClient NewUser() => _db.ClientFor($"pl-{Guid.NewGuid():N}");

    private static async Task<Guid> IdAsync(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return Guid.Parse((await response.Content.ReadAsStringAsync(Ct)).Trim('"'));
    }

    private static async Task<Guid> ProductAsync(HttpClient client, string name)
        => await IdAsync(await client.PostAsJsonAsync(
            "/api/v1/products", new CreateProductRequest(name, 100m, 10m, 10m, 10m, 1m, "g", null, null), Ct));

    private static async Task<Guid> RecipeAsync(HttpClient client, string name, Guid product)
        => await IdAsync(await client.PostAsJsonAsync(
            "/api/v1/recipes",
            new CreateRecipeRequest(name, null, null, 1, 5, [new RecipeIngredientRequest(product, 100m, "g")]), Ct));

    private static async Task<List<string>> ProductNamesAsync(HttpClient client, string query)
        => [.. (await client.GetFromJsonAsync<PagedList<ProductDto>>($"/api/v1/products?onlyMine=true&pageSize=50&{query}", Ct))!.Items.Select(p => p.Name)];

    private static async Task<List<string>> RecipeNamesAsync(HttpClient client, string query)
        => [.. (await client.GetFromJsonAsync<PagedList<RecipeDto>>($"/api/v1/recipes?onlyMine=true&pageSize=50&{query}", Ct))!.Items.Select(r => r.Name)];

    /// <summary>Products sort in Polish order by name in both directions, and ties on a nutrition column do too.</summary>
    [Fact]
    public async Task Products_SortInPolishAlphabeticalOrder()
    {
        var me = NewUser();
        foreach (var name in Alphabetical.Reverse())
            await ProductAsync(me, name);

        (await ProductNamesAsync(me, "sortBy=name")).ShouldBe(Alphabetical);
        (await ProductNamesAsync(me, "sortBy=name&sortDescending=true")).ShouldBe(Alphabetical.Reverse());
        (await ProductNamesAsync(me, "sortBy=protein")).ShouldBe(Alphabetical);
    }

    /// <summary>Recipes sort in Polish order by name.</summary>
    [Fact]
    public async Task Recipes_SortInPolishAlphabeticalOrder()
    {
        var me = NewUser();
        var product = await ProductAsync(me, "Woda");
        foreach (var name in Alphabetical.Reverse())
            await RecipeAsync(me, name, product);

        (await RecipeNamesAsync(me, "")).ShouldBe(Alphabetical);
    }

    /// <summary>Accents and case are ignored whichever side carries them; ł does not decompose, so it is listed on its own.</summary>
    [Theory]
    [InlineData("losos", new[] { "Losos wędzony", "Łosoś" })]
    [InlineData("łosoś", new[] { "Losos wędzony", "Łosoś" })]
    [InlineData("ŁOSOŚ", new[] { "Losos wędzony", "Łosoś" })]
    [InlineData("zurek", new[] { "Żurek" })]
    [InlineData("ŻUREK", new[] { "Żurek" })]
    [InlineData("wedz", new[] { "Losos wędzony" })]
    public async Task Search_IgnoresAccentsAndCase(string term, string[] expected)
    {
        var me = NewUser();
        var product = await ProductAsync(me, "Woda");
        foreach (var name in new[] { "Łosoś", "Losos wędzony", "Żurek", "Mak" })
        {
            await ProductAsync(me, name);
            await RecipeAsync(me, name, product);
        }

        var query = $"search={Uri.EscapeDataString(term)}";

        (await ProductNamesAsync(me, query)).ShouldBe(expected);
        (await RecipeNamesAsync(me, query)).ShouldBe(expected);
    }

    /// <summary>LIKE wildcards and the escape character in the user's text match only themselves.</summary>
    [Theory]
    [InlineData("%", "Sok 100%")]
    [InlineData("_", "a_b")]
    [InlineData("\\", "c\\d")]
    public async Task Search_TreatsWildcardsAsText(string term, string expected)
    {
        var me = NewUser();
        var product = await ProductAsync(me, "Woda");
        foreach (var name in new[] { "Sok 100%", "a_b", "c\\d" })
        {
            await ProductAsync(me, name);
            await RecipeAsync(me, name, product);
        }

        var query = $"search={Uri.EscapeDataString(term)}";

        (await ProductNamesAsync(me, query)).ShouldBe([expected]);
        (await RecipeNamesAsync(me, query)).ShouldBe([expected]);
    }

    /// <summary>The refusal to delete a product names the recipes using it in Polish order.</summary>
    [Fact]
    public async Task DeleteProductRefusal_ListsRecipesInPolishOrder()
    {
        var me = NewUser();
        var product = await ProductAsync(me, "Woda");
        foreach (var name in new[] { "Żur", "Mak", "Łazanki" })
            await RecipeAsync(me, name, product);

        var response = await me.DeleteAsync($"/api/v1/products/{product}", Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        body.GetProperty("errors").GetProperty("recipes").EnumerateArray().Select(e => e.GetString())
            .ShouldBe(["Łazanki", "Mak", "Żur"]);
    }

    /// <summary>The shopping list is in Polish order.</summary>
    [Fact]
    public async Task ShoppingList_IsInPolishOrder()
    {
        var me = NewUser();
        (await me.PutAsJsonAsync("/api/v1/meal-schedule", new UpdateMealScheduleRequest([new MealSlotRequest(null, "Breakfast", "07:00")]), Ct))
            .EnsureSuccessStatusCode();
        var slot = (await me.GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct))!.Slots[0].Id;
        var date = new DateOnly(2026, 3, 2);
        foreach (var name in new[] { "Żurek", "Mak", "Łosoś", "Cukier", "Ćma" })
        {
            var recipe = await RecipeAsync(me, name, await ProductAsync(me, name));
            await IdAsync(await me.PostAsJsonAsync("/api/v1/meals", new CreateMealEntryRequest(date, slot, recipe, 1m, null, null, 0), Ct));
        }

        var list = await me.GetFromJsonAsync<List<ShoppingListItemDto>>($"/api/v1/meals/shopping-list?From={date:yyyy-MM-dd}&To={date:yyyy-MM-dd}", Ct);

        list!.Select(i => i.ProductName).ShouldBe(["Cukier", "Ćma", "Łosoś", "Mak", "Żurek"]);
    }

    /// <summary>The import preview names the products with unknown nutrition in Polish order.</summary>
    [Fact]
    public async Task ImportPreview_ListsUnknownNutritionInPolishOrder()
    {
        var user = $"pl-{Guid.NewGuid():N}";
        await using var factory = new DietPlannerWebApplicationFactory(_db.ConnectionString, disposeAfterTest: false);
        using var scope = factory.Services.CreateScope();
        string[] names = ["Żurek", "Mak", "Łosoś"];
        var import = new ImportDto(
            [.. names.Select(n => new ImportProductDto(n, null, null, null, null, null, "g", null, null))],
            [new ImportRecipeDto("Obiad", null, null, 1, null, [.. names.Select(n => new ImportIngredientDto(n, 100m, "g"))])],
            [new ImportScheduleDto("2026-10-01", [new ImportMealDto("Lunch", "Obiad", 1m, null)])]);

        var preview = await scope.ServiceProvider.GetRequiredService<ICommandDispatcher>()
            .SendAsync<PreviewImportCommand, ImportPreviewDto>(new PreviewImportCommand(import, user, Guid.NewGuid()), Ct);

        preview.ProductsWithUnknownNutrition.ShouldBe(["Łosoś", "Mak", "Żurek"]);
    }

    /// <summary>
    /// A database with the C locale, where <c>lower()</c> leaves Ł and Ś alone, migrated by an owner that is not a
    /// superuser: the migrations may create what they need, and search and order still work.
    /// </summary>
    [Fact]
    public async Task CLocaleDatabase_MigratedByItsOwner_SearchesAndSorts()
    {
        var connectionString = await CreateCLocaleDatabaseAsync();

        await using var factory = new DietPlannerWebApplicationFactory(connectionString, disposeAfterTest: false);
        using var me = factory.CreateClient();
        foreach (var product in new[] { "Żurek", "Łosoś", "Mak" })
            await ProductAsync(me, product);

        (await ProductNamesAsync(me, "sortBy=name")).ShouldBe(["Łosoś", "Mak", "Żurek"]);
        (await ProductNamesAsync(me, $"search={Uri.EscapeDataString("łosoś")}")).ShouldBe(["Łosoś"]);
        (await ProductNamesAsync(me, "search=zurek")).ShouldBe(["Żurek"]);
    }

    /// <summary>An import that names catalog items with capital Polish letters reuses them; accents still tell names apart.</summary>
    [Fact]
    public async Task CLocaleDatabase_ImportReusesPolishNamesAndKeepsAccentsApart()
    {
        await using var factory = new DietPlannerWebApplicationFactory(await CreateCLocaleDatabaseAsync(), disposeAfterTest: false);
        using var me = factory.CreateClient();
        var salmon = await ProductAsync(me, "Łosoś");
        await ProductAsync(me, "ŻYTO");
        await RecipeAsync(me, "Śledź po żydowsku", salmon);

        // The exact stored name, another case of it, and the same letters without accents.
        var result = await ImportAsync(me, new ImportDto(
            [Product("Łosoś"), Product("żyto"), Product("Losos")],
            [
                new ImportRecipeDto("Śledź po żydowsku", null, null, 1, null, [new ImportIngredientDto("Łosoś", 100m, "g")]),
                new ImportRecipeDto("Sałatka", null, null, 1, null,
                    [new ImportIngredientDto("Łosoś", 100m, "g"), new ImportIngredientDto("żyto", 50m, "g"), new ImportIngredientDto("Losos", 10m, "g")])
            ],
            [new ImportScheduleDto("2026-10-01", [new ImportMealDto("Lunch", "ŚLEDŹ PO ŻYDOWSKU", 1m, null)])]));

        result.ShouldBe(new ImportStatsDto(1, 2, 1, 1, 1));
        (await ProductNamesAsync(me, "sortBy=name")).ShouldBe(["Losos", "Łosoś", "ŻYTO"], ignoreOrder: true);
        var salad = (await me.GetFromJsonAsync<PagedList<RecipeDto>>($"/api/v1/recipes?search={Uri.EscapeDataString("Sałatka")}", Ct))!.Items.Single();
        // The amounts tell the lines apart: each one must use the product spelled as the line spells it.
        salad.Ingredients.OrderByDescending(i => i.Amount).Select(i => i.ProductName).ShouldBe(["Łosoś", "ŻYTO", "Losos"]);
    }

    /// <summary>One plan that spells a new name in two cases creates one product and one recipe, which a later plan reuses.</summary>
    [Fact]
    public async Task CLocaleDatabase_ImportWithOneNameInTwoCases_CreatesItOnceAndReusesIt()
    {
        await using var factory = new DietPlannerWebApplicationFactory(await CreateCLocaleDatabaseAsync(), disposeAfterTest: false);
        using var me = factory.CreateClient();

        var result = await ImportAsync(me, new ImportDto(
            [Product("Łosoś"), Product("ŁOSOŚ")],
            [
                new ImportRecipeDto("Żurek", null, null, 1, null, [new ImportIngredientDto("łosoś", 100m, "g")]),
                new ImportRecipeDto("ŻUREK", null, null, 1, null, [new ImportIngredientDto("Łosoś", 100m, "g")])
            ],
            [new ImportScheduleDto("2026-10-01", [new ImportMealDto("Lunch", "żurek", 1m, null)])]));

        var again = await ImportAsync(me, new ImportDto(
            [Product("łosoś")],
            [new ImportRecipeDto("żUREK", null, null, 1, null, [new ImportIngredientDto("ŁOSOŚ", 100m, "g")])],
            [new ImportScheduleDto("2026-10-02", [new ImportMealDto("Lunch", "ŻUREK", 1m, null)])]));

        result.ShouldBe(new ImportStatsDto(1, 0, 1, 0, 1));
        again.ShouldBe(new ImportStatsDto(0, 1, 0, 1, 1));
    }

    /// <summary>The lookup by name returns items equal ignoring case only, although <c>upper()</c> also turns ß into SS.</summary>
    [Fact]
    public async Task CLocaleDatabase_LookupByNames_ReturnsOnlyNamesEqualIgnoringCase()
    {
        var connectionString = await CreateCLocaleDatabaseAsync();
        await using var factory = new DietPlannerWebApplicationFactory(connectionString, disposeAfterTest: false);
        using var me = factory.CreateClient();
        foreach (var name in new[] { "Łosoś", "Straße" })
            await RecipeAsync(me, name, await ProductAsync(me, name));
        await using var db = new DietPlannerDbContext(new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(connectionString).Options);
        string[] wanted = ["ŁOSOŚ", "STRASSE"];

        var products = await new ProductRepository(db).GetByNamesAsync(wanted, TestAuthHandler.TestUserId, Ct);
        var recipes = await new RecipeRepository(db).GetByNamesAsync(wanted, TestAuthHandler.TestUserId, Ct);

        products.Select(p => p.Name).ShouldBe(["Łosoś"]);
        recipes.Select(r => r.Name).ShouldBe(["Łosoś"]);
    }

    /// <summary>Paging over products and recipes with equal names returns each of them once, in id order.</summary>
    [Theory]
    [InlineData("products")]
    [InlineData("recipes")]
    public async Task Paging_OverEqualNames_ReturnsEachItemOnce(string resource)
    {
        var name = $"Żurek {Guid.NewGuid():N}";
        var ids = new List<Guid>();
        for (var i = 0; i < 5; i++)
        {
            // A name is unique per owner, so every copy has its own.
            var owner = NewUser();
            var product = await ProductAsync(owner, name);
            ids.Add(resource == "products" ? product : await RecipeAsync(owner, name, product));
        }

        await PublishAsync(resource, ids);
        var me = NewUser();

        var paged = new List<Guid>();
        for (var page = 1; page <= 3; page++)
        {
            var body = await me.GetFromJsonAsync<JsonElement>(
                $"/api/v1/{resource}?search={Uri.EscapeDataString(name)}&page={page}&pageSize=2", Ct);
            paged.AddRange(body.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()));
        }

        paged.ShouldBe(ids.Order());
    }

    /// <summary>
    /// Makes the items visible to everyone, rewriting the rows from the highest id down, so that the table's own
    /// order is not the expected one.
    /// </summary>
    private async Task PublishAsync(string resource, List<Guid> ids)
    {
        await using var connection = new NpgsqlConnection(_db.ConnectionString);
        await connection.OpenAsync(Ct);
        foreach (var id in ids.OrderDescending())
            await ExecuteAsync(connection, $"UPDATE {resource} SET visibility = 'Public' WHERE id = '{id}'");
    }

    private static ImportProductDto Product(string name) => new(name, 100m, 10m, 10m, 10m, 1m, "g", null, null);

    private static async Task<ImportStatsDto> ImportAsync(HttpClient client, ImportDto import)
    {
        var response = await client.PostAsJsonAsync("/api/v1/meals/import", import, Ct);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync(Ct));
        return (await response.Content.ReadFromJsonAsync<ImportResultDto>(Ct))!.Stats;
    }

    /// <summary>A database with the C locale next to the fixture's own, migrated by an owner that is not a superuser.</summary>
    private async Task<string> CreateCLocaleDatabaseAsync()
    {
        var name = $"owner_{Guid.NewGuid():N}";
        await using (var admin = new NpgsqlConnection(_db.ConnectionString))
        {
            await admin.OpenAsync(Ct);
            await ExecuteAsync(admin, $"CREATE ROLE {name} LOGIN PASSWORD 'test'");
            await ExecuteAsync(admin, $"CREATE DATABASE {name} OWNER {name} TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'");
        }

        var connectionString = new NpgsqlConnectionStringBuilder(_db.ConnectionString)
        {
            Database = name,
            Username = name,
            Password = "test"
        }.ConnectionString;
        var options = new DbContextOptionsBuilder<DietPlannerDbContext>().UseNpgsql(connectionString).Options;
        await using (var db = new DietPlannerDbContext(options))
            await db.Database.MigrateAsync(Ct);

        return connectionString;
    }

    private static async Task ExecuteAsync(NpgsqlConnection connection, string sql)
    {
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync(Ct);
    }
}
