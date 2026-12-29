namespace DietPlanner.Mcp;

using System.Globalization;
using System.Text.Json;
using DietPlanner.Application.Queries.GetGoal;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetProductById;
using DietPlanner.Application.Queries.GetProfile;
using DietPlanner.Application.Queries.GetRecipeById;
using DietPlanner.Application.Queries.GetWaterIntakeEntry;
using DietPlanner.Application.Queries.GetWeightEntries;
using DietPlanner.Application.Queries.SearchProducts;
using DietPlanner.Application.Queries.SearchRecipes;
using DietPlanner.Domain.Entities;
using DietPlanner.Domain.Services;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Web;

/// <summary>
/// The saved values that the diet tools clear because the caller left them out, delete, or overwrite.
/// Required arguments of a replacing tool are not listed: the tool refuses a call without them. Neither is
/// visibility, which is kept.
/// </summary>
/// <param name="caller">The caller bound to this call.</param>
/// <param name="queries">Reads the current record with the caller's access.</param>
internal sealed class DietLossReader(McpCaller caller, IQueryDispatcher queries) : IToolLossReader
{
    // Decimals the weight column holds.
    private const int WeightDecimals = 2;

    public IReadOnlyCollection<string> Tools { get; } =
    [
        "update_product", "update_recipe", "update_planned_meal", "set_goals", "set_profile",
        "override_meal", "reset_meal", "delete_planned_meal", "update_meal_schedule",
        "delete_water_intake", "delete_weight_entry", "log_weight",
    ];

    public async Task<ToolLoss> ReadAsync(string tool, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct) => tool switch
    {
        "update_product" => LeftOut(arguments, await ProductAsync(arguments["productId"].GetGuid(), ct)),
        "update_recipe" => LeftOut(arguments, await RecipeAsync(arguments["recipeId"].GetGuid(), arguments, ct)),
        "update_planned_meal" => LeftOut(arguments, PlannedFields(await MealAsync(arguments, ct))),
        "set_goals" => LeftOut(arguments, await GoalAsync(ct)),
        "set_profile" => LeftOut(arguments, await ProfileAsync(ct)),
        "override_meal" => Loss(ToolLoss.Cleared, FoodNotSentAgain(await MealAsync(arguments, ct), arguments)),
        "reset_meal" => Loss(ToolLoss.Cleared, Eaten(await MealAsync(arguments, ct))),
        "delete_planned_meal" => Loss(ToolLoss.Deleted, WholeMeal(await MealAsync(arguments, ct))),
        "update_meal_schedule" => Loss(ToolLoss.Cleared, await RemovedSlotsAsync(arguments, ct)),
        "delete_water_intake" => Loss(ToolLoss.Deleted, await DrinkAsync(arguments["intakeId"].GetGuid(), ct)),
        "delete_weight_entry" => Loss(ToolLoss.Deleted, await WeighInAsync(arguments["entryId"].GetGuid(), ct)),
        "log_weight" => Loss(ToolLoss.Replaced, await OldWeightAsync(arguments, ct)),
        _ => throw new ArgumentOutOfRangeException(nameof(tool), tool, "Not a tool of this reader."),
    };

    private static ToolLoss Loss(string kind, Dictionary<string, object?> saved)
        => new(kind, saved
            .Where(field => field.Value is not (null or "" or string[] { Length: 0 }))
            .ToDictionary(field => field.Key, field => field.Value!));

    private static ToolLoss LeftOut(IReadOnlyDictionary<string, JsonElement> arguments, Dictionary<string, object?> saved)
        => Loss(ToolLoss.Cleared, saved.Where(field => IsLeftOut(arguments, field.Key)).ToDictionary());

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

    private async Task<MealEntryDto> MealAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        Guid id = arguments["mealId"].GetGuid();
        IReadOnlyList<MealEntryDto> found = await queries.SendAsync<GetMealEntriesQuery, IReadOnlyList<MealEntryDto>>(
            new GetMealEntriesQuery(caller.PersonId(), null, null, caller.AuthSubject(), MealId: id), ct);
        return found.SingleOrDefault() ?? throw new NotFoundException("MealEntry", id);
    }

    private static Dictionary<string, object?> PlannedFields(MealEntryDto meal) => new()
    {
        ["notes"] = meal.Notes,
        ["mealTime"] = meal.MealTime?.ToString("HH:mm", CultureInfo.InvariantCulture),
        ["sequenceOrder"] = meal.SequenceOrder,
    };

    private static Dictionary<string, object?> FoodNotSentAgain(MealEntryDto meal, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        Guid? sentRecipe = arguments.TryGetValue("actualRecipeId", out JsonElement recipe) && recipe.ValueKind != JsonValueKind.Null
            ? recipe.GetGuid()
            : null;
        List<(Guid, decimal, string)> sent = arguments.TryGetValue("actualProducts", out JsonElement products) && products.ValueKind != JsonValueKind.Null
            ? [.. products.Deserialize<EatenProductInput[]>(JsonSerializerOptions.Web)!
                .Select(line => Line(line.ProductId, line.Amount, line.Unit))]
            : [];
        return new()
        {
            ["actualRecipeId"] = meal.ActualRecipe?.Id == sentRecipe ? null : meal.ActualRecipe?.Name,
            // One sent line keeps one saved line, and only with the same amount: the old amount is lost too.
            ["actualProducts"] = Lines(meal.ActualProducts.Where(line => !sent.Remove(Line(line.ProductId, line.Amount, line.Unit)))),
        };
    }

    // As it is stored, so that a line sent again in another spelling is the same line.
    private static (Guid, decimal, string) Line(Guid productId, decimal amount, string unit)
        => (productId, StoredAmount.Round(amount, MealEntryActualProduct.AmountDecimals), UnitConverter.Canonical(unit));

    // The tool refuses a snack and does not change a planned meal.
    private static Dictionary<string, object?> Eaten(MealEntryDto meal)
        => meal.RecipeId is null || meal.Status == nameof(MealEntryStatus.Planned)
            ? []
            : new()
            {
                ["status"] = meal.Status,
                ["actualRecipeId"] = meal.ActualRecipe?.Name,
                ["actualProducts"] = Lines(meal.ActualProducts),
            };

    private static Dictionary<string, object?> WholeMeal(MealEntryDto meal) => new()
    {
        ["date"] = meal.Date,
        ["slotId"] = meal.MealSlotName,
        ["recipeId"] = meal.RecipeName,
        ["servings"] = meal.RecipeId is null ? null : meal.Servings,
        ["notes"] = meal.Notes,
        ["mealTime"] = meal.MealTime?.ToString("HH:mm", CultureInfo.InvariantCulture),
        // A snack was never planned, so its status says nothing.
        ["status"] = meal.RecipeId is null || meal.Status == nameof(MealEntryStatus.Planned) ? null : meal.Status,
        ["actualRecipeId"] = meal.ActualRecipe?.Name,
        ["actualProducts"] = Lines(meal.ActualProducts),
    };

    private static string[] Lines(IEnumerable<ActualProductDto> products)
        => [.. products.Select(line => string.Create(CultureInfo.InvariantCulture, $"{line.ProductName} {line.Amount:0.###} {line.Unit}"))];

    private async Task<Dictionary<string, object?>> RemovedSlotsAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        MealScheduleConfigDto? schedule = await queries.SendAsync<GetMealScheduleQuery, MealScheduleConfigDto?>(
            new GetMealScheduleQuery(caller.PersonId(), caller.AuthSubject()), ct);

        // By id, as the tool does: a slot sent without its id is a new one, also under the same name.
        HashSet<Guid> kept = [.. arguments["slots"].EnumerateArray()
            .Where(slot => slot.TryGetProperty("id", out JsonElement id) && id.ValueKind != JsonValueKind.Null)
            .Select(slot => slot.GetProperty("id").GetGuid())];
        return new()
        {
            ["slots"] = schedule?.Slots.Where(slot => !kept.Contains(slot.Id)).Select(slot => $"{slot.Name} {slot.DefaultTime}").ToArray(),
        };
    }

    private async Task<Dictionary<string, object?>> DrinkAsync(Guid id, CancellationToken ct)
    {
        LoggedDrinkDto drink = await queries.SendAsync<GetWaterIntakeEntryQuery, LoggedDrinkDto>(new GetWaterIntakeEntryQuery(caller.PersonId(), id), ct);
        return new() { ["date"] = drink.Date, ["amountMl"] = drink.AmountMl, ["note"] = drink.Note };
    }

    private async Task<Dictionary<string, object?>> WeighInAsync(Guid id, CancellationToken ct)
    {
        IReadOnlyList<WeightEntryDto> found = await queries.SendAsync<GetWeightEntriesQuery, IReadOnlyList<WeightEntryDto>>(
            new GetWeightEntriesQuery(caller.PersonId(), null, null, EntryId: id), ct);
        WeightEntryDto entry = found.SingleOrDefault() ?? throw new NotFoundException("WeightEntry", id);
        return new() { ["date"] = entry.Date, ["weightKg"] = entry.WeightKg };
    }

    private async Task<Dictionary<string, object?>> OldWeightAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        DateOnly date = arguments["date"].Deserialize<DateOnly>();
        IReadOnlyList<WeightEntryDto> found = await queries.SendAsync<GetWeightEntriesQuery, IReadOnlyList<WeightEntryDto>>(
            new GetWeightEntriesQuery(caller.PersonId(), date, date), ct);
        decimal? saved = found.SingleOrDefault()?.WeightKg;
        decimal sent = StoredAmount.Round(arguments["weightKg"].Deserialize<decimal>(JsonSerializerOptions.Web), WeightDecimals);
        return new() { ["weightKg"] = saved == sent ? null : saved };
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
