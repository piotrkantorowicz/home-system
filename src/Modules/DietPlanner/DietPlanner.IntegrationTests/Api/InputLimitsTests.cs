namespace DietPlanner.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using DietPlanner.Api;
using DietPlanner.Domain;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.AspNetCore.Http;

/// <summary>Over-limit input is refused with the field that is wrong, never a 500.</summary>
[Collection(DatabaseCollectionDefinition.Name)]
public sealed class InputLimitsTests
{
    private readonly HttpClient _client;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="db">The shared database container fixture.</param>
    public InputLimitsTests(DatabaseFixture db)
        => _client = new DietPlannerWebApplicationFactory(db.ConnectionString).CreateClient();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>One weight range for the weight log and the profile.</summary>
    [Fact]
    public async Task Weight_OutsideTheRange_IsRefusedByLogAndProfile()
    {
        await RefusedAsync(await _client.PostAsJsonAsync("/api/v1/weight-entries",
            new LogWeightEntryRequest(TestClock.Today, InputLimits.MaxWeightKg + 1), Ct), "WeightKg");
        await RefusedAsync(await _client.PostAsJsonAsync("/api/v1/profile",
            new ProfileRequest(null, null, null, InputLimits.MaxWeightKg + 1, null, null), Ct), "CurrentWeightKg");
    }

    /// <summary>Texts longer than their columns are refused.</summary>
    [Fact]
    public async Task Texts_LongerThanTheColumns_AreRefused()
    {
        await RefusedAsync(await _client.PutAsJsonAsync("/api/v1/meal-schedule",
            new UpdateMealScheduleRequest([new MealSlotRequest(null, new string('a', InputLimits.SlotNameLength + 1), "12:00")]), Ct), "Slots[0].Name");
        await RefusedAsync(await _client.PostAsJsonAsync("/api/v1/hydration/intake",
            new LogWaterIntakeRequest(TestClock.Today, 250, new string('a', InputLimits.WaterNoteLength + 1)), Ct), "Note");
    }

    /// <summary>Energy and nutrients above what a food can hold are refused on create and update.</summary>
    [Fact]
    public async Task ProductNumbers_AboveTheMaximum_AreRefused()
    {
        var name = $"limit-{Guid.NewGuid():N}";
        var id = await CreateAsync(name);

        await RefusedAsync(await _client.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"{name}-2", InputLimits.MaxCaloriesPer100g + 1, null, null, null, null, "g", null, null), Ct), "Calories");
        await RefusedAsync(await _client.PutAsJsonAsync($"/api/v1/products/{id}",
            new UpdateProductRequest(name, InputLimits.MaxCaloriesPer100g + 1, null, null, null, null, "g", null, null), Ct), "Calories");
        await RefusedAsync(await _client.PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"{name}-3", null, InputLimits.MaxMacroGramsPer100g + 1, null, null, null, "g", null, null), Ct), "Protein");
        await RefusedAsync(await _client.PutAsJsonAsync($"/api/v1/products/{id}",
            new UpdateProductRequest(name, null, InputLimits.MaxMacroGramsPer100g + 1, null, null, null, "g", null, null), Ct), "Protein");
    }

    /// <summary>Renaming to a taken name answers like creating one: 422 on the name, not a 500.</summary>
    [Fact]
    public async Task Product_TakenName_IsRefusedOnTheName()
    {
        var (first, second) = ($"taken-{Guid.NewGuid():N}", $"taken-{Guid.NewGuid():N}");
        await CreateAsync(first);
        var id = await CreateAsync(second);

        var create = await _client.PostAsJsonAsync("/api/v1/products", Product(first), Ct);
        var rename = await _client.PutAsJsonAsync($"/api/v1/products/{id}",
            new UpdateProductRequest(first, 1m, null, null, null, null, "g", null, null), Ct);
        var keep = await _client.PutAsJsonAsync($"/api/v1/products/{id}",
            new UpdateProductRequest(second, 2m, null, null, null, null, "g", null, null), Ct);

        foreach (var response in new[] { create, rename })
        {
            response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
            (await response.Content.ReadFromJsonAsync<HttpValidationProblemDetails>(Ct))!.Errors.ShouldContainKey("Name");
        }

        keep.StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    private static CreateProductRequest Product(string name) => new(name, 1m, null, null, null, null, "g", null, null);

    private async Task<Guid> CreateAsync(string name)
    {
        var response = await _client.PostAsJsonAsync("/api/v1/products", Product(name), Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private static async Task RefusedAsync(HttpResponseMessage response, string field)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadFromJsonAsync<HttpValidationProblemDetails>(Ct))!.Errors.ShouldContainKey(field);
    }
}
