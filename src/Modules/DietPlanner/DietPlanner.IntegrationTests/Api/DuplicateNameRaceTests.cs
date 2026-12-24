namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

/// <summary>
/// The name check runs before the insert, so a parallel request can pass it too. The repositories here
/// never find a name, which leaves the unique index as the only guard.
/// </summary>
[Collection(DatabaseCollectionDefinition.Name)]
public sealed class DuplicateNameRaceTests : IDisposable
{
    private readonly DietPlannerWebApplicationFactory _factory;
    private readonly HttpClient _client;

    /// <summary>Creates the test class instance for one test, with its own user.</summary>
    /// <param name="db">The shared database container fixture.</param>
    public DuplicateNameRaceTests(DatabaseFixture db)
    {
        _factory = new DietPlannerWebApplicationFactory(db.ConnectionString, $"race-{Guid.NewGuid():N}");
        _client = _factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            Blind<IProductRepository>(services, inner => new BlindProducts(inner));
            Blind<IRecipeRepository>(services, inner => new BlindRecipes(inner));
        })).CreateClient();
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <inheritdoc />
    public void Dispose() => _factory.Dispose();

    /// <summary>A product create or rename that loses the race is refused, not a server error.</summary>
    [Fact]
    public async Task Product_NameTakenAfterTheCheck_Is422OnName()
    {
        await CreateAsync("/api/v1/products", Product("Race Rice"));
        var other = await CreateAsync("/api/v1/products", Product("Race Beans"));

        await ShouldRefuseNameAsync(await _client.PostAsJsonAsync("/api/v1/products", Product("Race Rice"), Ct));
        await ShouldRefuseNameAsync(await _client.PutAsJsonAsync($"/api/v1/products/{other}",
            new UpdateProductRequest("Race Rice", 100m, 1m, 1m, 1m, null, "g", null, null), Ct));
    }

    /// <summary>A recipe create or rename that loses the race is refused, not a server error.</summary>
    [Fact]
    public async Task Recipe_NameTakenAfterTheCheck_Is422OnName()
    {
        var productId = await CreateAsync("/api/v1/products", Product("Race Oats"));
        RecipeIngredientRequest[] ingredients = [new(productId, 50m, "g")];
        await CreateAsync("/api/v1/recipes", new CreateRecipeRequest("Race Soup", null, null, 1, null, ingredients));
        var other = await CreateAsync("/api/v1/recipes", new CreateRecipeRequest("Race Stew", null, null, 1, null, ingredients));

        await ShouldRefuseNameAsync(await _client.PostAsJsonAsync("/api/v1/recipes",
            new CreateRecipeRequest("Race Soup", null, null, 1, null, ingredients), Ct));
        await ShouldRefuseNameAsync(await _client.PutAsJsonAsync($"/api/v1/recipes/{other}",
            new UpdateRecipeRequest("Race Soup", null, null, 1, null, ingredients), Ct));
    }

    /// <summary>An import that loses the race for a product or a recipe name is refused, not a server error.</summary>
    [Theory]
    [InlineData("Race Flour", "Race Bread")]
    [InlineData("Race Yeast", "Race Toast")]
    public async Task Import_NameTakenWhileImporting_Is422(string product, string recipe)
    {
        var existing = await CreateAsync("/api/v1/products", Product("Race Flour " + product));
        if (product == "Race Flour")
        {
            await CreateAsync("/api/v1/products", Product(product));
        }
        else
        {
            await CreateAsync("/api/v1/recipes",
                new CreateRecipeRequest(recipe, null, null, 1, null, [new RecipeIngredientRequest(existing, 50m, "g")]));
        }

        var plan = new ImportDto(
            [new ImportProductDto(product, 100m, 1m, 1m, 1m, null, "g", null, null)],
            [new ImportRecipeDto(recipe, null, null, 1, null, [new ImportIngredientDto(product, 50m, "g")])],
            []);

        var response = await _client.PostAsJsonAsync("/api/v1/meals/import", plan, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("Run the import again");
    }

    private static CreateProductRequest Product(string name) => new(name, 100m, 1m, 1m, 1m, null, "g", null, null);

    private static async Task ShouldRefuseNameAsync(HttpResponseMessage response)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("\"Name\"");
    }

    private static void Blind<TRepository>(IServiceCollection services, Func<TRepository, TRepository> wrap)
        where TRepository : class
    {
        var implementation = services.Single(d => d.ServiceType == typeof(TRepository)).ImplementationType!;
        services.TryAddScoped(implementation);
        services.RemoveAll<TRepository>();
        services.AddScoped(sp => wrap((TRepository)sp.GetRequiredService(implementation)));
    }

    private async Task<Guid> CreateAsync<T>(string url, T body)
    {
        var response = await _client.PostAsJsonAsync(url, body, Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private sealed class BlindProducts(IProductRepository inner) : IProductRepository
    {
        public Task<Product?> GetByNameAsync(string name, string userId, CancellationToken ct = default) => Task.FromResult<Product?>(null);

        public Task<Product?> GetByIdAsync(ProductId id, CancellationToken ct = default) => inner.GetByIdAsync(id, ct);

        public Task<IReadOnlyList<Product>> GetByIdsAsync(IReadOnlyCollection<ProductId> ids, CancellationToken ct = default)
            => inner.GetByIdsAsync(ids, ct);

        public Task<IReadOnlyList<Product>> GetByNamesAsync(IReadOnlyCollection<string> names, string userId, CancellationToken ct = default)
            => Task.FromResult<IReadOnlyList<Product>>([]);

        public Task AddAsync(Product product, CancellationToken ct = default) => inner.AddAsync(product, ct);

        public void Update(Product product) => inner.Update(product);

        public void Delete(Product product) => inner.Delete(product);
    }

    private sealed class BlindRecipes(IRecipeRepository inner) : IRecipeRepository
    {
        public Task<Recipe?> GetByNameAsync(string name, string userId, CancellationToken ct = default) => Task.FromResult<Recipe?>(null);

        public Task<Recipe?> GetByIdAsync(RecipeId id, CancellationToken ct = default) => inner.GetByIdAsync(id, ct);

        public Task<IReadOnlyList<Recipe>> GetByNamesAsync(IReadOnlyCollection<string> names, string userId, CancellationToken ct = default)
            => Task.FromResult<IReadOnlyList<Recipe>>([]);

        public Task AddAsync(Recipe recipe, CancellationToken ct = default) => inner.AddAsync(recipe, ct);

        public void Update(Recipe recipe) => inner.Update(recipe);

        public void Delete(Recipe recipe) => inner.Delete(recipe);
    }
}
