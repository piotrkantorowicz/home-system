namespace DietPlanner.IntegrationTests.Mcp;

using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Shared.Abstractions.Core.Domain;
using Shared.Infrastructure.Web;

/// <summary>#1192 — which saved values a replacing tool would clear, read as the caller before the tool runs.</summary>
public sealed class DietLossReaderTests(DatabaseFixture db) : IClassFixture<DatabaseFixture>
{
    private readonly McpTestHost _mcp = db.Mcp;
    private readonly string _tag = Guid.CreateVersion7().ToString("N")[^8..];

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Targets left out or sent as null are listed with their saved value; a changed one is not.</summary>
    [Fact]
    public async Task SetGoals_LeavingTargetsOut_ListsThem()
    {
        var me = $"loss-goal-{_tag}";
        await RunAsync(me, "set_goals", new { dailyCalorieTarget = 2200, proteinGrams = 120m, fatGrams = 70m });

        var loss = await LossAsync(me, "set_goals", new { dailyCalorieTarget = 2000, fatGrams = (decimal?)null });
        var kept = await LossAsync(me, "set_goals", new { dailyCalorieTarget = 2000, proteinGrams = 110m, fatGrams = 60m });

        loss.Kind.ShouldBe(ToolLoss.Cleared);
        Json(loss).ShouldBe("""{"proteinGrams":120,"fatGrams":70}""");
        kept.Values.ShouldBeEmpty();
    }

    /// <summary>The profile behaves the same, and a first save has nothing to lose.</summary>
    [Fact]
    public async Task SetProfile_LeavingFieldsOut_ListsThem()
    {
        var me = $"loss-profile-{_tag}";
        var first = await LossAsync(me, "set_profile", new { heightCm = 180m });
        await RunAsync(me, "set_profile", new { dateOfBirth = "1990-05-04", heightCm = 180m, activityLevel = "VeryActive" });

        var loss = await LossAsync(me, "set_profile", new { heightCm = 181m });

        first.Values.ShouldBeEmpty();
        Json(loss).ShouldBe("""{"dateOfBirth":"1990-05-04","activityLevel":"VeryActive"}""");
    }

    /// <summary>Unknown nutrition of a product is not listed, and visibility never is because the tool keeps it.</summary>
    [Fact]
    public async Task UpdateProduct_LeavingNutritionOut_ListsIt()
    {
        var me = $"loss-product-{_tag}";
        var id = await ProductAsync(me, "Oats", 380m, 13m);

        var loss = await LossAsync(me, "update_product", new { productId = id, name = "Oats", unit = "g", caloriesPer100g = 370m });

        Json(loss).ShouldBe("""{"proteinPer100g":13}""");
    }

    /// <summary>A recipe also names the ingredient lines that are not sent again.</summary>
    [Fact]
    public async Task UpdateRecipe_LeavingFieldsAndIngredientsOut_ListsThem()
    {
        var me = $"loss-recipe-{_tag}";
        var (oats, milk) = (await ProductAsync(me, "Oats", 380m, null), await ProductAsync(me, "Milk", 60m, null));
        var response = await _mcp.Rest(me).PostAsJsonAsync("/api/v1/recipes", new CreateRecipeRequest($"Porridge {_tag}", "Warm", "Stir.", 1, 5,
            [new RecipeIngredientRequest(oats, 80m, "g"), new RecipeIngredientRequest(milk, 300m, "ml")], "Private"), Ct);
        response.EnsureSuccessStatusCode();
        var id = await response.Content.ReadFromJsonAsync<Guid>(Ct);

        var loss = await LossAsync(me, "update_recipe",
            new { recipeId = id, name = "Porridge", servings = 1, instructions = "Stir.", ingredients = new[] { new { productId = oats, amount = 90m, unit = "g" } } });

        Json(loss).ShouldBe($$"""{"description":"Warm","prepTimeMinutes":5,"ingredients":["Milk {{_tag}} 300 ml"]}""");
    }

    /// <summary>A meal's note and time are listed, also when the update moves it to another day.</summary>
    [Fact]
    public async Task UpdatePlannedMeal_LeavingNoteAndTimeOut_ListsThem()
    {
        var me = $"loss-meal-{_tag}";
        var meal = await MealAsync(me);
        await RunAsync(me, "update_planned_meal", new
        {
            mealId = meal.Id,
            date = "2026-11-05",
            slotId = meal.MealSlotId,
            recipeId = meal.RecipeId,
            servings = 1m,
            notes = "No salt",
            mealTime = "12:30",
            sequenceOrder = 2,
        });

        var loss = await LossAsync(me, "update_planned_meal",
            new { mealId = meal.Id, date = "2026-11-09", slotId = meal.MealSlotId, recipeId = meal.RecipeId, servings = 2m, sequenceOrder = 2 });

        Json(loss).ShouldBe("""{"notes":"No salt","mealTime":"12:30"}""");
    }

    /// <summary>Another person's private product and a meal outside the caller's diary cannot be read through a preview.</summary>
    [Fact]
    public async Task ForeignRecords_CannotBeRead()
    {
        var (me, stranger) = ($"loss-me-{_tag}", $"loss-stranger-{_tag}");
        var product = await ProductAsync(me, "Secret", 100m, 5m);
        var meal = await MealAsync(me);

        await Should.ThrowAsync<NotFoundException>(() => LossAsync(stranger, "update_product", new { productId = product, name = "x", unit = "g" }));
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(stranger, "update_planned_meal", new { mealId = meal.Id }));
    }

    private McpToolInvoker Invoker => _mcp.Host.Services.GetRequiredService<McpToolInvoker>();

    private static ClaimsPrincipal User(string subject) => new(new ClaimsIdentity(
        [new Claim("sub", subject), new Claim("person_id", TestAuthHandler.PersonIdFor(subject).ToString())], "test"));

    private static Dictionary<string, JsonElement> Args(object args)
        => JsonSerializer.SerializeToElement(args).EnumerateObject().ToDictionary(p => p.Name, p => p.Value);

    // Trailing zeros of a stored decimal do not matter.
    private static string Json(ToolLoss loss)
        => JsonSerializer.Serialize(loss.Values.ToDictionary(v => v.Key, v => v.Value is decimal number ? number / 1.0000000000000000000000000000m : v.Value));

    private async Task<ToolLoss> LossAsync(string subject, string tool, object args)
        => (await Invoker.ReadLossAsync(User(subject), tool, Args(args), Ct)).ShouldNotBeNull();

    private async Task RunAsync(string subject, string tool, object args)
        => (await Invoker.InvokeAsync(User(subject), tool, Args(args), Ct)).IsError.ShouldNotBe(true);

    private async Task<Guid> ProductAsync(string subject, string name, decimal calories, decimal? protein)
    {
        var response = await _mcp.Rest(subject).PostAsJsonAsync("/api/v1/products",
            new CreateProductRequest($"{name} {_tag}", calories, protein, null, null, null, "g", null, null, "Private"), Ct);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<Guid>(Ct);
    }

    private async Task<MealEntryDto> MealAsync(string subject)
    {
        var (recipe, product) = ($"Stew {_tag}", $"Stew {_tag} base");
        (await _mcp.Rest(subject).PostAsJsonAsync("/api/v1/meals/import", new ImportDto(
            [new ImportProductDto(product, 120m, null, null, null, null, "g", null, null)],
            [new ImportRecipeDto(recipe, null, null, 1, null, [new ImportIngredientDto(product, 250m, "g")])],
            [new ImportScheduleDto("2026-11-05", [new ImportMealDto("Lunch", recipe, 1m, null), new ImportMealDto("Dinner", recipe, 1m, "Another meal")])]), Ct)).EnsureSuccessStatusCode();
        return (await _mcp.Rest(subject).GetFromJsonAsync<IReadOnlyList<MealEntryDto>>("/api/v1/meals?from=2026-11-05&to=2026-11-05", Ct))!.Single(m => m.Notes is null);
    }
}
