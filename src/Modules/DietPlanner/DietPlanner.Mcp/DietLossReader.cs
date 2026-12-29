namespace DietPlanner.Mcp;

using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using DietPlanner.Application.Queries.GetDietReminderSettings;
using DietPlanner.Application.Queries.GetGoal;
using DietPlanner.Application.Queries.GetHydrationConfig;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetProductById;
using DietPlanner.Application.Queries.GetProfile;
using DietPlanner.Application.Queries.GetRecipeById;
using DietPlanner.Application.Queries.GetWaterIntakeEntry;
using DietPlanner.Application.Queries.GetWeightEntries;
using DietPlanner.Application.Queries.SearchProducts;
using DietPlanner.Application.Queries.SearchRecipes;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Entities;
using DietPlanner.Domain.Services;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Web;

/// <summary>
/// The saved values that the diet tools clear because the caller left them out, delete, or overwrite.
/// A required argument that is left out is not listed, because the tool refuses the call. Neither is a
/// visibility that is left out, which is kept.
/// </summary>
/// <param name="caller">The caller bound to this call.</param>
/// <param name="queries">Reads the current record with the caller's access.</param>
internal sealed class DietLossReader(McpCaller caller, IQueryDispatcher queries) : IToolLossReader
{
    // Decimals the columns of weights and of the height hold.
    private const int BodyDecimals = 2;

    // Decimals the density column of a product holds. Its nutrition is stored as it is sent.
    private const int DensityDecimals = 3;

    // Decimals the piece weight column of a product holds.
    private const int PieceDecimals = 2;

    // Decimals the amount column of an ingredient holds.
    private const int IngredientDecimals = 2;

    // Reads arguments as leniently as the tools do.
    private static readonly JsonSerializerOptions Json = new(JsonSerializerOptions.Web) { Converters = { new JsonStringEnumConverter() } };

    public IReadOnlyCollection<string> Tools { get; } =
    [
        "update_product", "update_recipe", "update_planned_meal", "set_goals", "set_profile",
        "override_meal", "reset_meal", "delete_planned_meal", "update_meal_schedule",
        "delete_water_intake", "delete_weight_entry", "log_weight", "update_hydration_config", "update_diet_reminders",
    ];

    public async Task<ToolLoss> ReadAsync(string tool, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct) => tool switch
    {
        "update_product" => await ProductAsync(arguments, ct),
        "update_recipe" => await RecipeAsync(arguments, ct),
        "update_planned_meal" => Planned(arguments, await MealAsync(arguments, ct)),
        "set_goals" => await GoalAsync(arguments, ct),
        "set_profile" => await ProfileAsync(arguments, ct),
        "override_meal" => Loss(ToolLoss.Cleared, FoodNotSentAgain(await MealAsync(arguments, ct), arguments)),
        "reset_meal" => Loss(ToolLoss.Cleared, Eaten(await MealAsync(arguments, ct))),
        "delete_planned_meal" => Loss(ToolLoss.Deleted, WholeMeal(await MealAsync(arguments, ct))),
        "update_meal_schedule" => await SlotsAsync(arguments, ct),
        "delete_water_intake" => Loss(ToolLoss.Deleted, await DrinkAsync(arguments["intakeId"].GetGuid(), ct)),
        "delete_weight_entry" => await WeighInAsync(arguments["entryId"].GetGuid(), ct),
        "log_weight" => Loss(ToolLoss.Replaced, await OldWeightAsync(arguments, ct)),
        "update_hydration_config" => Loss(ToolLoss.Replaced, await HydrationAsync(arguments, ct)),
        "update_diet_reminders" => Loss(ToolLoss.Replaced, await RemindersAsync(arguments, ct)),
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

    private async Task<ToolLoss> ProductAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        Guid id = arguments["productId"].GetGuid();
        ProductDto product = await queries.SendAsync<GetProductByIdQuery, ProductDto?>(new GetProductByIdQuery(id, caller.AuthSubject()), ct)
            ?? throw new NotFoundException("Product", id);
        return ToolLoss.Both(
            LeftOut(arguments, new()
            {
                ["caloriesPer100g"] = product.Calories,
                ["proteinPer100g"] = product.Protein,
                ["carbsPer100g"] = product.Carbs,
                ["fatPer100g"] = product.Fat,
                ["fiberPer100g"] = product.Fiber,
                ["densityGramsPerMl"] = product.DensityGramsPerMl,
                ["gramPerPiece"] = product.GramPerPiece,
            }),
            Loss(ToolLoss.Replaced, new()
            {
                ["name"] = Old(arguments, "name", product.Name),
                ["unit"] = Old(arguments, "unit", product.DefaultUnit, UnitConverter.Canonical),
                ["caloriesPer100g"] = Old(arguments, "caloriesPer100g", product.Calories),
                ["proteinPer100g"] = Old(arguments, "proteinPer100g", product.Protein),
                ["carbsPer100g"] = Old(arguments, "carbsPer100g", product.Carbs),
                ["fatPer100g"] = Old(arguments, "fatPer100g", product.Fat),
                ["fiberPer100g"] = Old(arguments, "fiberPer100g", product.Fiber),
                ["densityGramsPerMl"] = OldAmount(arguments, "densityGramsPerMl", product.DensityGramsPerMl, DensityDecimals),
                ["gramPerPiece"] = OldAmount(arguments, "gramPerPiece", product.GramPerPiece, PieceDecimals),
                ["visibility"] = OldCode(arguments, "visibility", product.Visibility),
            }));
    }

    private async Task<ToolLoss> RecipeAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        Guid id = arguments["recipeId"].GetGuid();
        RecipeDto recipe = await queries.SendAsync<GetRecipeByIdQuery, RecipeDto?>(new GetRecipeByIdQuery(id, caller.AuthSubject()), ct)
            ?? throw new NotFoundException("Recipe", id);

        // By product, which a recipe lists only once.
        ILookup<Guid, (Guid, decimal, string)> sent = arguments["ingredients"].Deserialize<RecipeIngredientInput[]>(Json)!
            .ToLookup(line => line.ProductId, line => Line(line.ProductId, line.Amount, line.Unit, IngredientDecimals));
        ILookup<bool, string> lines = recipe.Ingredients
            .Where(line => !sent[line.ProductId].Contains(Line(line.ProductId, line.Amount, line.Unit, IngredientDecimals)))
            .OrderBy(line => line.ProductName, StringComparer.Ordinal)
            .ToLookup(
                line => sent.Contains(line.ProductId),
                line => string.Create(CultureInfo.InvariantCulture, $"{line.ProductName} {line.Amount:0.###} {line.Unit}"));

        return ToolLoss.Both(
            LeftOut(arguments, new()
            {
                ["description"] = recipe.Description,
                ["instructions"] = recipe.Instructions,
                ["prepTimeMinutes"] = recipe.PrepTimeMinutes,
                [RemovedIngredients] = lines[false].ToArray(),
            }),
            Loss(ToolLoss.Replaced, new()
            {
                ["name"] = Old(arguments, "name", recipe.Name),
                ["servings"] = Old(arguments, "servings", recipe.Servings),
                ["description"] = Old(arguments, "description", recipe.Description),
                ["instructions"] = Old(arguments, "instructions", recipe.Instructions),
                ["prepTimeMinutes"] = Old(arguments, "prepTimeMinutes", recipe.PrepTimeMinutes),
                ["visibility"] = OldCode(arguments, "visibility", recipe.Visibility),
                ["ingredients"] = lines[true].ToArray(),
            }));
    }

    private async Task<MealEntryDto> MealAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        Guid id = arguments["mealId"].GetGuid();
        IReadOnlyList<MealEntryDto> found = await queries.SendAsync<GetMealEntriesQuery, IReadOnlyList<MealEntryDto>>(
            new GetMealEntriesQuery(caller.PersonId(), null, null, caller.AuthSubject(), MealId: id), ct);
        return found.SingleOrDefault() ?? throw new NotFoundException("MealEntry", id);
    }

    private static ToolLoss Planned(IReadOnlyDictionary<string, JsonElement> arguments, MealEntryDto meal)
    {
        // The tool refuses a snack.
        if (meal.RecipeId is null)
            return Loss(ToolLoss.Cleared, []);

        string? time = meal.MealTime?.ToString("HH:mm", CultureInfo.InvariantCulture);
        return ToolLoss.Both(
            LeftOut(arguments, new() { ["notes"] = meal.Notes, ["mealTime"] = time, ["sequenceOrder"] = meal.SequenceOrder }),
            Loss(ToolLoss.Replaced, new()
            {
                ["date"] = Old(arguments, "date", meal.Date),
                // Compared by id, shown by name.
                ["slotId"] = Old(arguments, "slotId", meal.MealSlotId) is null ? null : meal.MealSlotName,
                ["recipeId"] = Old(arguments, "recipeId", meal.RecipeId) is null ? null : meal.RecipeName,
                ["servings"] = OldAmount(arguments, "servings", meal.Servings, MealEntry.ServingsDecimals),
                ["notes"] = Old(arguments, "notes", meal.Notes),
                ["mealTime"] = Old(arguments, "mealTime", meal.MealTime) is null ? null : time,
                ["sequenceOrder"] = Old(arguments, "sequenceOrder", meal.SequenceOrder),
            }));
    }

    private static Dictionary<string, object?> FoodNotSentAgain(MealEntryDto meal, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        Guid? sentRecipe = arguments.TryGetValue("actualRecipeId", out JsonElement recipe) && recipe.ValueKind != JsonValueKind.Null
            ? recipe.GetGuid()
            : null;
        List<(Guid, decimal, string)> sent = arguments.TryGetValue("actualProducts", out JsonElement products) && products.ValueKind != JsonValueKind.Null
            ? [.. products.Deserialize<EatenProductInput[]>(Json)!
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
    private static (Guid, decimal, string) Line(
        Guid productId, decimal amount, string unit, int decimals = MealEntryActualProduct.AmountDecimals)
        => (productId, StoredAmount.Round(amount, decimals), UnitConverter.Canonical(unit));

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

    private Dictionary<string, object?> WholeMeal(MealEntryDto meal) => new()
    {
        // Only for somebody else's meal: the caller knows their own.
        ["personId"] = meal.PersonId == caller.PersonId() ? null : meal.PersonName,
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

    private async Task<ToolLoss> SlotsAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        MealScheduleConfigDto? schedule = await queries.SendAsync<GetMealScheduleQuery, MealScheduleConfigDto?>(
            new GetMealScheduleQuery(caller.PersonId(), caller.AuthSubject()), ct);

        // By id, as the tool does: a slot sent without its id is a new one, also under the same name.
        ILookup<Guid?, MealSlotEdit> sent = arguments["slots"].Deserialize<MealSlotEdit[]>(Json)!.ToLookup(slot => slot.Id);
        string[] Saved(Func<MealSlotDto, bool> isLost)
            => [.. (schedule?.Slots ?? []).Where(isLost).Select(slot => $"{slot.Name} {slot.DefaultTime}")];
        return ToolLoss.Both(
            Loss(ToolLoss.Cleared, new() { ["slots"] = Saved(slot => !sent.Contains(slot.Id)) }),
            Loss(ToolLoss.Replaced, new() { ["slots"] = Saved(slot => sent[slot.Id].Any(edit => IsOtherSlot(edit, slot))) }));
    }

    private static bool IsOtherSlot(MealSlotEdit sent, MealSlotDto saved)
        => sent.Name != saved.Name
            || !TimeOnly.TryParse(sent.DefaultTime, CultureInfo.InvariantCulture, out TimeOnly time)
            || time != TimeOnly.Parse(saved.DefaultTime, CultureInfo.InvariantCulture);

    private async Task<Dictionary<string, object?>> HydrationAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        HydrationConfigDto? saved = await queries.SendAsync<GetHydrationConfigQuery, HydrationConfigDto?>(new GetHydrationConfigQuery(caller.PersonId()), ct);
        return saved is null
            ? []
            : new()
            {
                ["dailyWaterTargetMl"] = Old(arguments, "dailyWaterTargetMl", saved.DailyWaterTargetMl),
                ["glassSizeMl"] = Old(arguments, "glassSizeMl", saved.GlassSizeMl),
                ["trackWaterIntake"] = Old(arguments, "trackWaterIntake", saved.TrackWaterIntake),
            };
    }

    private async Task<Dictionary<string, object?>> RemindersAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        DietReminderSettingsDto? saved = await queries.SendAsync<GetDietReminderSettingsQuery, DietReminderSettingsDto?>(
            new GetDietReminderSettingsQuery(caller.PersonId()), ct);
        return saved is null
            ? []
            : new()
            {
                ["mealRemindersEnabled"] = Old(arguments, "mealRemindersEnabled", saved.MealRemindersEnabled),
                ["mealReminderLeadTimeMinutes"] = Old(arguments, "mealReminderLeadTimeMinutes", saved.MealReminderLeadTimeMinutes),
                ["mealMissedGraceMinutes"] = Old(arguments, "mealMissedGraceMinutes", saved.MealMissedGraceMinutes),
                ["waterRemindersEnabled"] = Old(arguments, "waterRemindersEnabled", saved.WaterRemindersEnabled),
                ["waterReminderIntervalMinutes"] = Old(arguments, "waterReminderIntervalMinutes", saved.WaterReminderIntervalMinutes),
                ["waterWindowStart"] = Old(arguments, "waterWindowStart", saved.WaterWindowStart),
                ["waterWindowEnd"] = Old(arguments, "waterWindowEnd", saved.WaterWindowEnd),
                ["weeklySummaryEnabled"] = Old(arguments, "weeklySummaryEnabled", saved.WeeklySummaryEnabled),
                ["weeklySummaryDayOfWeek"] = Old(arguments, "weeklySummaryDayOfWeek", saved.WeeklySummaryDayOfWeek),
                ["weeklySummaryTimeOfDay"] = Old(arguments, "weeklySummaryTimeOfDay", saved.WeeklySummaryTimeOfDay),
                ["goalAlertsEnabled"] = Old(arguments, "goalAlertsEnabled", saved.GoalAlertsEnabled),
            };
    }

    // The saved value when the call sends another one; a value that is left out is not another one.
    // Times and days are written as the tool takes them.
    private static object? Old<T>(IReadOnlyDictionary<string, JsonElement> arguments, string name, T saved, Func<T, T>? asStored = null)
    {
        if (IsLeftOut(arguments, name))
            return null;
        T sent = arguments[name].Deserialize<T>(Json)!;
        if (EqualityComparer<T>.Default.Equals(asStored is null ? sent : asStored(sent), saved))
            return null;
        return saved switch
        {
            TimeOnly time => time.ToString("HH:mm", CultureInfo.InvariantCulture),
            DayOfWeek day => day.ToString(),
            _ => saved,
        };
    }

    private static object? OldAmount(IReadOnlyDictionary<string, JsonElement> arguments, string name, decimal? saved, int decimals)
        => Old(arguments, name, saved, sent => StoredAmount.Round(sent!.Value, decimals));

    // A name from a fixed list, which the tools take in any case.
    private static string? OldCode(IReadOnlyDictionary<string, JsonElement> arguments, string name, string? saved)
        => IsLeftOut(arguments, name) || string.Equals(arguments[name].GetString()!.Trim(), saved, StringComparison.OrdinalIgnoreCase)
            ? null
            : saved;

    private async Task<Dictionary<string, object?>> DrinkAsync(Guid id, CancellationToken ct)
    {
        LoggedDrinkDto drink = await queries.SendAsync<GetWaterIntakeEntryQuery, LoggedDrinkDto>(new GetWaterIntakeEntryQuery(caller.PersonId(), id), ct);
        return new() { ["date"] = drink.Date, ["amountMl"] = drink.AmountMl, ["note"] = drink.Note };
    }

    private Task<IReadOnlyList<WeightEntryDto>> WeighInsAsync(DateOnly? from, CancellationToken ct)
        => queries.SendAsync<GetWeightEntriesQuery, IReadOnlyList<WeightEntryDto>>(new GetWeightEntriesQuery(caller.PersonId(), from, null), ct);

    private async Task<decimal?> CurrentWeightAsync(CancellationToken ct)
        => (await queries.SendAsync<GetProfileQuery, UserProfileDto?>(new GetProfileQuery(caller.PersonId()), ct))?.CurrentWeightKg;

    // As DeleteWeightEntryCommandHandler: the current weight falls back to the latest weigh-in that is left, or to none.
    private async Task<ToolLoss> WeighInAsync(Guid id, CancellationToken ct)
    {
        IReadOnlyList<WeightEntryDto> all = await WeighInsAsync(null, ct);
        WeightEntryDto entry = all.SingleOrDefault(weighIn => weighIn.Id == id) ?? throw new NotFoundException("WeightEntry", id);
        decimal? next = all.Where(weighIn => weighIn.Id != id).MaxBy(weighIn => weighIn.Date)?.WeightKg;
        decimal? current = await CurrentWeightAsync(ct);
        return ToolLoss.Both(
            Loss(ToolLoss.Deleted, new() { ["date"] = entry.Date, ["weightKg"] = entry.WeightKg }),
            Loss(next is null ? ToolLoss.Cleared : ToolLoss.Replaced, new() { ["currentWeightKg"] = current == next ? null : current }));
    }

    // As LogWeightEntryCommandHandler: a day before the latest weigh-in leaves the current weight as it is.
    private async Task<Dictionary<string, object?>> OldWeightAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        DateOnly date = arguments["date"].Deserialize<DateOnly>();
        IReadOnlyList<WeightEntryDto> since = await WeighInsAsync(date, ct);
        decimal? saved = since.SingleOrDefault(weighIn => weighIn.Date == date)?.WeightKg;
        decimal? current = since.Any(weighIn => weighIn.Date > date) ? null : await CurrentWeightAsync(ct);
        decimal sent = StoredAmount.Round(arguments["weightKg"].Deserialize<decimal>(Json), BodyDecimals);
        return new()
        {
            ["weightKg"] = saved == sent ? null : saved,
            ["currentWeightKg"] = current == sent ? null : current,
        };
    }

    private async Task<ToolLoss> GoalAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        GoalDto? goal = await queries.SendAsync<GetGoalQuery, GoalDto?>(new GetGoalQuery(caller.PersonId()), ct);
        return ToolLoss.Both(
            LeftOut(arguments, new()
            {
                ["dailyCalorieTarget"] = goal?.DailyCalorieTarget,
                ["proteinGrams"] = goal?.ProteinGrams,
                ["carbsGrams"] = goal?.CarbsGrams,
                ["fatGrams"] = goal?.FatGrams,
                ["fiberGrams"] = goal?.FiberGrams,
            }),
            Loss(ToolLoss.Replaced, new()
            {
                ["dailyCalorieTarget"] = Old(arguments, "dailyCalorieTarget", goal?.DailyCalorieTarget),
                ["proteinGrams"] = Old(arguments, "proteinGrams", goal?.ProteinGrams),
                ["carbsGrams"] = Old(arguments, "carbsGrams", goal?.CarbsGrams),
                ["fatGrams"] = Old(arguments, "fatGrams", goal?.FatGrams),
                ["fiberGrams"] = Old(arguments, "fiberGrams", goal?.FiberGrams),
            }));
    }

    private async Task<ToolLoss> ProfileAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        UserProfileDto? profile = await queries.SendAsync<GetProfileQuery, UserProfileDto?>(new GetProfileQuery(caller.PersonId()), ct);
        return ToolLoss.Both(
            LeftOut(arguments, new()
            {
                ["dateOfBirth"] = profile?.DateOfBirth,
                ["gender"] = profile?.Gender,
                ["heightCm"] = profile?.HeightCm,
                ["currentWeightKg"] = profile?.CurrentWeightKg,
                ["targetWeightKg"] = profile?.TargetWeightKg,
                ["activityLevel"] = profile?.ActivityLevel,
            }),
            Loss(ToolLoss.Replaced, new()
            {
                ["dateOfBirth"] = Old(arguments, "dateOfBirth", profile?.DateOfBirth),
                ["gender"] = OldCode(arguments, "gender", profile?.Gender),
                ["heightCm"] = OldAmount(arguments, "heightCm", profile?.HeightCm, BodyDecimals),
                ["currentWeightKg"] = OldAmount(arguments, "currentWeightKg", profile?.CurrentWeightKg, BodyDecimals),
                ["targetWeightKg"] = OldAmount(arguments, "targetWeightKg", profile?.TargetWeightKg, BodyDecimals),
                ["activityLevel"] = OldCode(arguments, "activityLevel", profile?.ActivityLevel),
            }));
    }
}
