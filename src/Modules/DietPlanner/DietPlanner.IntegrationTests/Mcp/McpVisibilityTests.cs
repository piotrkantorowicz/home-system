namespace DietPlanner.IntegrationTests.Mcp;

using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.IntegrationTests.Infrastructure;
using DietPlanner.Mcp;

/// <summary>An agent decides between private and household only: making a product or recipe public is left to the app.</summary>
public sealed class McpVisibilityTests(DatabaseFixture db) : IClassFixture<DatabaseFixture>
{
    private static readonly string WriteScopes = $"{DietPlannerMcp.ReadScope} {DietPlannerMcp.WriteScope}";

    private readonly McpTestHost _mcp = db.Mcp;
    private readonly string _tag = Guid.CreateVersion7().ToString("N")[^8..];

    /// <summary>All four tools refuse Public, in every spelling the commands would accept, and write nothing.</summary>
    [Theory]
    [InlineData("Public")]
    [InlineData("public")]
    [InlineData(" Public ")]
    [InlineData("2")]
    public async Task WriteTools_WithPublic_AreRefusedAndChangeNothing(string visibility)
    {
        var me = $"vis-refuse-{_tag}";
        var product = await ProductAsync(me, "Private");
        var recipe = await RecipeAsync(me, "Private", product);
        await using var client = await _mcp.ConnectAsync(me, WriteScopes);

        string[] errors =
        [
            await McpTestHost.CallExpectingErrorAsync(client, "create_product",
                With(ProductFields($"New {_tag}"), ("operationKey", Guid.CreateVersion7().ToString()), ("visibility", visibility))),
            await McpTestHost.CallExpectingErrorAsync(client, "create_recipe",
                With(RecipeFields($"New {_tag}", product), ("operationKey", Guid.CreateVersion7().ToString()), ("visibility", visibility))),
            await McpTestHost.CallExpectingErrorAsync(client, "update_product",
                With(ProductFields($"Changed {_tag}"), ("productId", product), ("visibility", visibility))),
            await McpTestHost.CallExpectingErrorAsync(client, "update_recipe",
                With(RecipeFields($"Changed {_tag}", product), ("recipeId", recipe), ("visibility", visibility))),
        ];

        errors.ShouldAllBe(e => e.Contains("Only the app can make an item public"));
        var products = await McpTestHost.CallAsync<CatalogPageDto<CatalogProductDto>>(client, "search_products", new() { ["query"] = _tag });
        var recipes = await McpTestHost.CallAsync<CatalogPageDto<CatalogRecipeDto>>(client, "search_recipes", new() { ["query"] = _tag });
        products.Items.Select(p => (p.Name, p.Visibility)).ShouldBe([($"Oats {_tag}", "Private")]);
        recipes.Items.Select(r => (r.Name, r.Visibility)).ShouldBe([($"Porridge {_tag}", "Private")]);
    }

    /// <summary>The two allowed names are accepted in any casing and stored under their own spelling.</summary>
    [Theory]
    [InlineData("private", "Private")]
    [InlineData("HOUSEHOLD", "Household")]
    public async Task CreateProduct_WithAnotherCasing_StoresTheVisibility(string visibility, string stored)
    {
        await using var client = await _mcp.ConnectAsync($"vis-case-{_tag}", WriteScopes);

        await McpTestHost.CallAsync<CreatedProductDto>(client, "create_product",
            With(ProductFields($"New {_tag}"), ("operationKey", Guid.CreateVersion7().ToString()), ("visibility", visibility)));

        var products = await McpTestHost.CallAsync<CatalogPageDto<CatalogProductDto>>(client, "search_products", new() { ["query"] = _tag });
        products.Items.ShouldHaveSingleItem().Visibility.ShouldBe(stored);
    }

    /// <summary>An item made public in the app can still be changed by an agent that leaves visibility out, and stays public.</summary>
    [Fact]
    public async Task UpdateTools_WithoutVisibility_KeepAnItemPublic()
    {
        var me = $"vis-keep-{_tag}";
        var product = await ProductAsync(me, "Public");
        var recipe = await RecipeAsync(me, "Public", product);
        await using var client = await _mcp.ConnectAsync(me, WriteScopes);

        var updatedProduct = await McpTestHost.CallAsync<CatalogProductDto>(client, "update_product",
            With(ProductFields($"Rolled oats {_tag}"), ("productId", product)));
        var updatedRecipe = await McpTestHost.CallAsync<CatalogRecipeDto>(client, "update_recipe",
            With(RecipeFields($"Best porridge {_tag}", product), ("recipeId", recipe)));

        (updatedProduct.Name, updatedProduct.Visibility).ShouldBe(($"Rolled oats {_tag}", "Public"));
        (updatedRecipe.Name, updatedRecipe.Visibility).ShouldBe(($"Best porridge {_tag}", "Public"));
    }

    private static Dictionary<string, object?> ProductFields(string name) => new() { ["name"] = name, ["unit"] = "g" };

    private static Dictionary<string, object?> RecipeFields(string name, Guid product)
        => new() { ["name"] = name, ["servings"] = 1, ["ingredients"] = new[] { new { productId = product, amount = 80m, unit = "g" } } };

    private static Dictionary<string, object?> With(Dictionary<string, object?> args, params (string Key, object? Value)[] more)
    {
        foreach (var (key, value) in more)
            args[key] = value;
        return args;
    }

    private Task<Guid> ProductAsync(string subject, string visibility)
        => CreateAsync(subject, "products", new CreateProductRequest($"Oats {_tag}", 380m, null, null, null, null, "g", null, null, visibility));

    private Task<Guid> RecipeAsync(string subject, string visibility, Guid product)
        => CreateAsync(subject, "recipes",
            new CreateRecipeRequest($"Porridge {_tag}", null, null, 1, null, [new RecipeIngredientRequest(product, 80m, "g")], visibility));

    private async Task<Guid> CreateAsync<T>(string subject, string resource, T request)
    {
        var response = await _mcp.Rest(subject).PostAsJsonAsync($"/api/v1/{resource}", request, TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(TestContext.Current.CancellationToken);
    }
}
