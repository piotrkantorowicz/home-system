namespace DietPlanner.Mcp;

using System.Globalization;
using System.Text.Json;
using DietPlanner.Application.Queries.GetGoal;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetProductById;
using DietPlanner.Application.Queries.GetProfile;
using DietPlanner.Application.Queries.GetRecipeById;
using DietPlanner.Application.Queries.SearchProducts;
using DietPlanner.Application.Queries.SearchRecipes;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Web;

/// <summary>
/// The saved values that the replacing tools clear, because the caller left them out. Required arguments
/// are not listed: the tool refuses a call without them. Neither is visibility, which is kept.
/// </summary>
/// <param name="caller">The caller bound to this call.</param>
/// <param name="queries">Reads the current record with the caller's access.</param>
internal sealed class DietLossReader(McpCaller caller, IQueryDispatcher queries) : IToolLossReader
{
    public IReadOnlyCollection<string> Tools { get; } = ["update_product", "update_recipe", "update_planned_meal", "set_goals", "set_profile"];

    public async Task<ToolLoss> ReadAsync(string tool, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        Dictionary<string, object?> saved = tool switch
        {
            "update_product" => await ProductAsync(arguments["productId"].GetGuid(), ct),
            "update_recipe" => await RecipeAsync(arguments["recipeId"].GetGuid(), arguments, ct),
            "update_planned_meal" => await MealAsync(arguments["mealId"].GetGuid(), ct),
            "set_goals" => await GoalAsync(ct),
            "set_profile" => await ProfileAsync(ct),
            _ => throw new ArgumentOutOfRangeException(nameof(tool), tool, "Not a tool of this reader."),
        };
        return new ToolLoss(ToolLoss.Cleared, saved
            .Where(field => field.Value is not (null or "") && IsLeftOut(arguments, field.Key))
            .ToDictionary(field => field.Key, field => field.Value!));
    }

    private static bool IsLeftOut(IReadOnlyDictionary<string, JsonElement> arguments, string name)
        => name == RemovedIngredients
            || !arguments.TryGetValue(name, out JsonElement value)
            || value.ValueKind == JsonValueKind.Null
            || (value.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(value.GetString()));

    // The argument itself is always sent; the value holds only the lines that are missing from it.
    private const string RemovedIngredients = "ingredients";

    private async Task<Dictionary<string, object?>> ProductAsync(Guid id, CancellationToken ct)
    {
        ProductDto product = await queries.SendAsync<GetProductByIdQuery, ProductDto?>(new GetProductByIdQuery(id, caller.AuthSubject()), ct)
            ?? throw new NotFoundException("Product", id);
        return new()
        {
            ["caloriesPer100g"] = product.Calories,
            ["proteinPer100g"] = product.Protein,
            ["carbsPer100g"] = product.Carbs,
            ["fatPer100g"] = product.Fat,
            ["fiberPer100g"] = product.Fiber,
            ["densityGramsPerMl"] = product.DensityGramsPerMl,
            ["gramPerPiece"] = product.GramPerPiece,
        };
    }

    private async Task<Dictionary<string, object?>> RecipeAsync(Guid id, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        RecipeDto recipe = await queries.SendAsync<GetRecipeByIdQuery, RecipeDto?>(new GetRecipeByIdQuery(id, caller.AuthSubject()), ct)
            ?? throw new NotFoundException("Recipe", id);

        // One sent line keeps one saved line, so a product listed twice and sent once counts as removed once.
        List<Guid> sent = [.. arguments["ingredients"].EnumerateArray().Select(line => line.GetProperty("productId").GetGuid())];
        string[] removed = [.. recipe.Ingredients
            .Where(line => !sent.Remove(line.ProductId))
            .Select(line => string.Create(CultureInfo.InvariantCulture, $"{line.ProductName} {line.Amount:0.###} {line.Unit}"))];
        return new()
        {
            ["description"] = recipe.Description,
            ["instructions"] = recipe.Instructions,
            ["prepTimeMinutes"] = recipe.PrepTimeMinutes,
            [RemovedIngredients] = removed.Length > 0 ? removed : null,
        };
    }

    private async Task<Dictionary<string, object?>> MealAsync(Guid id, CancellationToken ct)
    {
        IReadOnlyList<MealEntryDto> found = await queries.SendAsync<GetMealEntriesQuery, IReadOnlyList<MealEntryDto>>(
            new GetMealEntriesQuery(caller.PersonId(), null, null, caller.AuthSubject(), MealId: id), ct);
        MealEntryDto meal = found.SingleOrDefault() ?? throw new NotFoundException("MealEntry", id);
        return new()
        {
            ["notes"] = meal.Notes,
            ["mealTime"] = meal.MealTime?.ToString("HH:mm", CultureInfo.InvariantCulture),
            ["sequenceOrder"] = meal.SequenceOrder,
        };
    }

    private async Task<Dictionary<string, object?>> GoalAsync(CancellationToken ct)
    {
        GoalDto? goal = await queries.SendAsync<GetGoalQuery, GoalDto?>(new GetGoalQuery(caller.PersonId()), ct);
        return new()
        {
            ["dailyCalorieTarget"] = goal?.DailyCalorieTarget,
            ["proteinGrams"] = goal?.ProteinGrams,
            ["carbsGrams"] = goal?.CarbsGrams,
            ["fatGrams"] = goal?.FatGrams,
            ["fiberGrams"] = goal?.FiberGrams,
        };
    }

    private async Task<Dictionary<string, object?>> ProfileAsync(CancellationToken ct)
    {
        UserProfileDto? profile = await queries.SendAsync<GetProfileQuery, UserProfileDto?>(new GetProfileQuery(caller.PersonId()), ct);
        return new()
        {
            ["dateOfBirth"] = profile?.DateOfBirth,
            ["gender"] = profile?.Gender,
            ["heightCm"] = profile?.HeightCm,
            ["currentWeightKg"] = profile?.CurrentWeightKg,
            ["targetWeightKg"] = profile?.TargetWeightKg,
            ["activityLevel"] = profile?.ActivityLevel,
        };
    }
}
