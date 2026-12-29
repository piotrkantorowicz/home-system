namespace DietPlanner.IntegrationTests.Mcp;

using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using DietPlanner.Api;
using DietPlanner.Application.Commands.ValidateImport;
using DietPlanner.Application.Queries.GetMealEntries;
using DietPlanner.Application.Queries.GetMealSchedule;
using DietPlanner.Application.Queries.GetWaterIntake;
using DietPlanner.Application.Queries.GetWeightEntries;
using DietPlanner.IntegrationTests.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Shared.Abstractions.Core.Domain;
using Shared.Infrastructure.Web;

/// <summary>#1192, #1225, #1366, #1379 — which saved values a write would clear, delete or overwrite, read as the caller before the tool runs.</summary>
public sealed class DietLossReaderTests(DatabaseFixture db) : IClassFixture<DatabaseFixture>
{
    private readonly McpTestHost _mcp = db.Mcp;
    private readonly string _tag = Guid.CreateVersion7().ToString("N")[^8..];

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Targets left out or sent as null are cleared, and one that changes is replaced; both are listed with their saved value.</summary>
    [Fact]
    public async Task SetGoals_LeavingTargetsOut_ListsThem()
    {
        var me = $"loss-goal-{_tag}";
        await RunAsync(me, "set_goals", new { dailyCalorieTarget = 2200, proteinGrams = 120m, fatGrams = 70m });

        var loss = await LossAsync(me, "set_goals", new { dailyCalorieTarget = 2000, fatGrams = (decimal?)null });
        var kept = await LossAsync(me, "set_goals", new { dailyCalorieTarget = 2000, proteinGrams = 110m, fatGrams = 60m });

        loss.Kind.ShouldBe(ToolLoss.Cleared);
        Json(loss).ShouldBe("""{"proteinGrams":120,"fatGrams":70}""");
        Also(loss).ShouldBe("""{"dailyCalorieTarget":2200}""");
        kept.Values.ShouldBeEmpty();
        Also(kept).ShouldBe("""{"dailyCalorieTarget":2200,"proteinGrams":120,"fatGrams":70}""");
    }

    /// <summary>Targets that stay the same are not listed, and a first save has nothing to lose.</summary>
    [Fact]
    public async Task SetGoals_ListsOnlyTheTargetsThatChange()
    {
        var me = $"loss-goal-same-{_tag}";
        var goal = new { dailyCalorieTarget = 2200, proteinGrams = 120.125m, carbsGrams = 200m, fatGrams = 70m, fiberGrams = 30m };
        var first = await LossAsync(me, "set_goals", goal);
        await RunAsync(me, "set_goals", goal);

        var same = await LossAsync(me, "set_goals", goal);
        var changed = await LossAsync(me, "set_goals", new { dailyCalorieTarget = 2200, proteinGrams = 120.12m, carbsGrams = 210m, fatGrams = 70.0m, fiberGrams = 31m });

        foreach (var loss in new[] { first, same })
        {
            loss.Values.ShouldBeEmpty();
            loss.Also.ShouldBeNull();
        }
        changed.Values.ShouldBeEmpty();
        Also(changed).ShouldBe("""{"proteinGrams":120.125,"carbsGrams":200,"fiberGrams":30}""");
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
        first.Also.ShouldBeNull();
        Json(loss).ShouldBe("""{"dateOfBirth":"1990-05-04","activityLevel":"VeryActive"}""");
        Also(loss).ShouldBe("""{"heightCm":180}""");
    }

    /// <summary>A profile value is compared the way it is stored: two decimals, and names in any case.</summary>
    [Fact]
    public async Task SetProfile_ListsOnlyTheValuesThatChange()
    {
        var me = $"loss-profile-same-{_tag}";
        await RunAsync(me, "set_profile", new
        {
            dateOfBirth = "1990-05-04",
            gender = "Female",
            heightCm = 170.5m,
            currentWeightKg = 70.25m,
            targetWeightKg = 65m,
            activityLevel = "VeryActive",
        });

        var same = await LossAsync(me, "set_profile", new
        {
            dateOfBirth = "1990-05-04",
            gender = "female",
            heightCm = 170.501m,
            currentWeightKg = 70.249m,
            targetWeightKg = 65.004m,
            activityLevel = "veryactive",
        });
        var changed = await LossAsync(me, "set_profile", new
        {
            dateOfBirth = "1991-05-04",
            gender = "Other",
            heightCm = 171m,
            currentWeightKg = 70.24m,
            targetWeightKg = 64m,
            activityLevel = "Sedentary",
        });

        same.Values.ShouldBeEmpty();
        same.Also.ShouldBeNull();
        changed.Values.ShouldBeEmpty();
        Also(changed).ShouldBe(
            """{"dateOfBirth":"1990-05-04","gender":"Female","heightCm":170.5,"currentWeightKg":70.25,"targetWeightKg":65,"activityLevel":"VeryActive"}""");
    }

    /// <summary>Unknown nutrition of a product is not listed, and neither is a visibility that is left out, which the tool keeps.</summary>
    [Fact]
    public async Task UpdateProduct_LeavingNutritionOut_ListsIt()
    {
        var me = $"loss-product-{_tag}";
        var id = await ProductAsync(me, "Oats", 380m, 13m);

        var loss = await LossAsync(me, "update_product", new { productId = id, name = "Oats", unit = "g", caloriesPer100g = 370m });

        Json(loss).ShouldBe("""{"proteinPer100g":13}""");
        Also(loss).ShouldBe($$"""{"name":"Oats {{_tag}}","caloriesPer100g":380}""");
    }

    /// <summary>A product value is compared the way it is stored: the unit by its usual spelling, density and piece weight rounded.</summary>
    [Fact]
    public async Task UpdateProduct_ListsOnlyTheValuesThatChange()
    {
        var me = $"loss-product-same-{_tag}";
        var name = $"Milk {_tag}";
        var id = await ProductAsync(me, "Milk", 60m, 3.2m);
        object Product(string sentName, string unit, decimal calories, decimal density, decimal piece, string visibility) => new
        {
            productId = id,
            name = sentName,
            unit,
            caloriesPer100g = calories,
            proteinPer100g = 3.2m,
            densityGramsPerMl = density,
            gramPerPiece = piece,
            visibility,
        };
        await RunAsync(me, "update_product", Product(name, "ml", 60m, 1.03m, 250m, "Private"));

        var same = await LossAsync(me, "update_product", Product(name, "ML", 60.0m, 1.0301m, 250.001m, "private"));
        var changed = await LossAsync(me, "update_product", Product("Whole milk", "g", 60.001m, 1.031m, 251m, "Household"));

        same.Values.ShouldBeEmpty();
        same.Also.ShouldBeNull();
        changed.Values.ShouldBeEmpty();
        Also(changed).ShouldBe(
            $$"""{"name":"{{name}}","unit":"ml","caloriesPer100g":60,"densityGramsPerMl":1.03,"gramPerPiece":250,"visibility":"Private"}""");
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
        Also(loss).ShouldBe($$"""{"name":"Porridge {{_tag}}","ingredients":["Oats {{_tag}} 80 g"]}""");
    }

    /// <summary>A recipe lists every saved value that a new one overwrites; a line is matched by its product, amount and unit.</summary>
    [Fact]
    public async Task UpdateRecipe_ListsTheValuesThatChange()
    {
        var me = $"loss-recipe-new-{_tag}";
        var (oats, milk) = (await ProductAsync(me, "Oats", 380m, null), await ProductAsync(me, "Milk", 60m, null));
        var eggs = await ProductAsync(me, "Eggs", 140m, null);
        var name = $"Porridge {_tag}";
        var response = await _mcp.Rest(me).PostAsJsonAsync("/api/v1/recipes", new CreateRecipeRequest(name, "Warm", "Stir.", 1, 5,
            [new RecipeIngredientRequest(oats, 80m, "g"), new RecipeIngredientRequest(eggs, 20m, "g"), new RecipeIngredientRequest(milk, 300m, "ml")], "Private"), Ct);
        response.EnsureSuccessStatusCode();
        var id = await response.Content.ReadFromJsonAsync<Guid>(Ct);

        var changed = await LossAsync(me, "update_recipe", new
        {
            recipeId = id,
            name,
            servings = 2,
            description = "Cold",
            instructions = "Shake.",
            prepTimeMinutes = 6,
            visibility = "Household",
            ingredients = new[] { Eaten(eggs, 20m, "g"), Eaten(oats, 90m, "g"), Eaten(milk, 0.3m, "l") },
        });
        var same = await LossAsync(me, "update_recipe", new
        {
            recipeId = id,
            name,
            servings = 1,
            description = "Warm",
            instructions = "Stir.",
            prepTimeMinutes = 5,
            visibility = "private",
            ingredients = new[] { Eaten(milk, 300.001m, "ML"), Eaten(oats, 80m, "g"), Eaten(eggs, 20m, "g") },
        });

        changed.Values.ShouldBeEmpty();
        Also(changed).ShouldBe(
            $$"""{"servings":1,"description":"Warm","instructions":"Stir.","prepTimeMinutes":5,"visibility":"Private","ingredients":["Milk {{_tag}} 300 ml","Oats {{_tag}} 80 g"]}""");
        same.Values.ShouldBeEmpty();
        same.Also.ShouldBeNull();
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
        Also(loss).ShouldBe("""{"date":"2026-11-05","servings":1}""");
    }

    /// <summary>A planned meal lists what changes, with the old slot and recipe by name; an empty note clears the saved one.</summary>
    [Fact]
    public async Task UpdatePlannedMeal_ListsOnlyTheValuesThatChange()
    {
        var me = $"loss-meal-same-{_tag}";
        var meal = await MealAsync(me);
        var dinner = (await _mcp.Rest(me).GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct))!.Slots.Single(s => s.Name == "Dinner").Id;
        object Planned(string date, Guid slotId, Guid? recipeId, decimal servings, string notes, string mealTime, int sequenceOrder)
            => new { mealId = meal.Id, date, slotId, recipeId, servings, notes, mealTime, sequenceOrder };
        await RunAsync(me, "update_planned_meal", Planned("2026-11-05", meal.MealSlotId, meal.RecipeId, 1.5m, "No salt", "12:30", 2));

        var same = await LossAsync(me, "update_planned_meal", Planned("2026-11-05", meal.MealSlotId, meal.RecipeId, 1.501m, "No salt", "12:30:00", 2));
        var changed = await LossAsync(me, "update_planned_meal", Planned("2026-11-06", dinner, Guid.CreateVersion7(), 2m, "Salt", "13:00", 3));
        var emptyNote = await LossAsync(me, "update_planned_meal", Planned("2026-11-05", meal.MealSlotId, meal.RecipeId, 1.5m, " ", "12:30", 2));

        same.Values.ShouldBeEmpty();
        same.Also.ShouldBeNull();
        changed.Values.ShouldBeEmpty();
        Also(changed).ShouldBe(
            $$"""{"date":"2026-11-05","slotId":"Lunch","recipeId":"Stew {{_tag}}","servings":1.5,"notes":"No salt","mealTime":"12:30","sequenceOrder":2}""");
        Json(emptyNote).ShouldBe("""{"notes":"No salt"}""");
        emptyNote.Also.ShouldBeNull();
    }

    /// <summary>What was recorded as eaten is listed when it is left out or its amount changes; a line that is sent again is not.</summary>
    [Fact]
    public async Task OverrideMeal_LeavingRecordedFoodOut_ListsIt()
    {
        var me = $"loss-override-{_tag}";
        var meal = await MealAsync(me);
        var (oats, milk) = (await ProductAsync(me, "Oats", 380m, null), await ProductAsync(me, "Milk", 60m, null));
        var first = await LossAsync(me, "override_meal", new { mealId = meal.Id, actualProducts = new[] { Eaten(oats, 80m, "g") } });
        await RunAsync(me, "override_meal", new
        {
            mealId = meal.Id,
            actualRecipeId = meal.RecipeId,
            actualProducts = new[] { Eaten(oats, 80m, "g"), Eaten(milk, 300m, "ml") },
        });

        var loss = await LossAsync(me, "override_meal", new { mealId = meal.Id, actualProducts = new[] { Eaten(oats, 90m, "g") } });
        var recipeOnly = await LossAsync(me, "override_meal", new { mealId = meal.Id, actualRecipeId = meal.RecipeId });
        var kept = await LossAsync(me, "override_meal",
            new { mealId = meal.Id, actualRecipeId = meal.RecipeId, actualProducts = new[] { Eaten(milk, 300m, "ml"), Eaten(oats, 80m, "g") } });

        first.Values.ShouldBeEmpty();
        loss.Kind.ShouldBe(ToolLoss.Cleared);
        Json(loss).ShouldBe($$"""{"actualRecipeId":"Stew {{_tag}}","actualProducts":["Oats {{_tag}} 80 g","Milk {{_tag}} 300 ml"]}""");
        Json(recipeOnly).ShouldBe($$"""{"actualProducts":["Oats {{_tag}} 80 g","Milk {{_tag}} 300 ml"]}""");
        kept.Values.ShouldBeEmpty();
    }

    /// <summary>With one product on two lines, the line that is missing is named, not the one that was sent again.</summary>
    [Fact]
    public async Task OverrideMeal_SameProductTwice_ListsTheLineLeftOut()
    {
        var me = $"loss-override-twice-{_tag}";
        var meal = await MealAsync(me);
        var oats = await ProductAsync(me, "Oats", 380m, null);
        await RunAsync(me, "override_meal", new { mealId = meal.Id, actualProducts = new[] { Eaten(oats, 80m, "g"), Eaten(oats, 30m, "g") } });

        var loss = await LossAsync(me, "override_meal", new { mealId = meal.Id, actualProducts = new[] { Eaten(oats, 30.0001m, "g") } });

        Json(loss).ShouldBe($$"""{"actualProducts":["Oats {{_tag}} 80 g"]}""");
    }

    /// <summary>A reset loses that the meal was eaten and what was recorded; a planned meal has nothing to lose.</summary>
    [Fact]
    public async Task ResetMeal_ListsWhatWasRecorded()
    {
        var me = $"loss-reset-{_tag}";
        var meal = await MealAsync(me);
        var oats = await ProductAsync(me, "Oats", 380m, null);

        var planned = await LossAsync(me, "reset_meal", new { mealId = meal.Id });
        await RunAsync(me, "complete_meal", new { mealId = meal.Id });
        var done = await LossAsync(me, "reset_meal", new { mealId = meal.Id });
        await RunAsync(me, "override_meal", new { mealId = meal.Id, actualProducts = new[] { Eaten(oats, 80m, "g") } });
        var modified = await LossAsync(me, "reset_meal", new { mealId = meal.Id });

        planned.Values.ShouldBeEmpty();
        done.Kind.ShouldBe(ToolLoss.Cleared);
        Json(done).ShouldBe("""{"status":"Done"}""");
        Json(modified).ShouldBe($$"""{"status":"Modified","actualProducts":["Oats {{_tag}} 80 g"]}""");
    }

    /// <summary>A deleted meal is described by its day, slot, recipe and, once eaten, what was recorded.</summary>
    [Fact]
    public async Task DeletePlannedMeal_ListsTheMeal()
    {
        var me = $"loss-delete-meal-{_tag}";
        var meal = await MealAsync(me);
        var oats = await ProductAsync(me, "Oats", 380m, null);

        var planned = await LossAsync(me, "delete_planned_meal", new { mealId = meal.Id });
        await RunAsync(me, "override_meal", new { mealId = meal.Id, actualProducts = new[] { Eaten(oats, 80m, "g") } });
        var eaten = await LossAsync(me, "delete_planned_meal", new { mealId = meal.Id });

        planned.Kind.ShouldBe(ToolLoss.Deleted);
        Json(planned).ShouldBe($$"""{"date":"2026-11-05","slotId":"Lunch","recipeId":"Stew {{_tag}}","servings":1}""");
        Json(eaten).ShouldBe(
            $$"""{"date":"2026-11-05","slotId":"Lunch","recipeId":"Stew {{_tag}}","servings":1,"status":"Modified","actualProducts":["Oats {{_tag}} 80 g"]}""");
    }

    /// <summary>A snack was never planned: deleting it lists no status, and an update, which the tool refuses, loses nothing.</summary>
    [Fact]
    public async Task Snack_ListsNoStatusAndNoUpdate()
    {
        var me = $"loss-snack-{_tag}";
        var slot = (await MealAsync(me)).MealSlotId;
        var oats = await ProductAsync(me, "Oats", 380m, null);
        (await _mcp.Rest(me).PostAsJsonAsync("/api/v1/meals/snacks",
            new { date = "2025-10-05", mealSlotId = slot, products = new[] { Eaten(oats, 30m, "g") } }, Ct)).EnsureSuccessStatusCode();
        var snack = (await _mcp.Rest(me).GetFromJsonAsync<IReadOnlyList<MealEntryDto>>("/api/v1/meals?from=2025-10-05&to=2025-10-05", Ct))!.Single();

        var loss = await LossAsync(me, "delete_planned_meal", new { mealId = snack.Id });
        var refused = await LossAsync(me, "update_planned_meal",
            new { mealId = snack.Id, date = "2025-10-06", slotId = slot, recipeId = Guid.CreateVersion7(), servings = 2m });

        Json(loss).ShouldBe($$"""{"date":"2025-10-05","slotId":"Lunch","actualProducts":["Oats {{_tag}} 30 g"]}""");
        refused.Values.ShouldBeEmpty();
        refused.Also.ShouldBeNull();
    }

    /// <summary>An adult may delete a meal of another household member, so the card says whose it is.</summary>
    [Fact]
    public async Task DeletePlannedMeal_OfAHouseholdMember_ListsTheMeal()
    {
        var (me, partner) = ($"loss-partner-me-{_tag}", $"loss-partner-{_tag}");
        _mcp.Households.Join(me, partner);
        var meal = await MealAsync(partner);

        var loss = await LossAsync(me, "delete_planned_meal", new { mealId = meal.Id });

        var shown = await _mcp.Rest(me).GetFromJsonAsync<IReadOnlyList<MealEntryDto>>(
            $"/api/v1/meals?from=2026-11-05&to=2026-11-05&personId={meal.PersonId}", Ct);
        loss.Values["personId"].ShouldBe(shown![0].PersonName.ShouldNotBeNull());
        loss.Values["date"].ShouldBe(meal.Date);
        loss.Values["slotId"].ShouldBe("Lunch");
    }

    /// <summary>Slots are matched by id, as the tool does: a renamed slot stays, one sent without its id is removed.</summary>
    [Fact]
    public async Task UpdateMealSchedule_LeavingSlotsOut_ListsThem()
    {
        var me = $"loss-schedule-{_tag}";
        var first = await LossAsync(me, "update_meal_schedule", new { slots = new[] { new { name = "Lunch", defaultTime = "12:00" } } });
        await RunAsync(me, "update_meal_schedule",
            new { slots = new[] { new { name = "Breakfast", defaultTime = "08:00" }, new { name = "Lunch", defaultTime = "12:00" } } });
        var slots = (await _mcp.Rest(me).GetFromJsonAsync<MealScheduleConfigDto>("/api/v1/meal-schedule", Ct))!.Slots;

        var loss = await LossAsync(me, "update_meal_schedule", new
        {
            slots = new object[] { new { id = slots[0].Id, name = "Early", defaultTime = "07:00" }, new { name = "Lunch", defaultTime = "12:00" } },
        });
        var kept = await LossAsync(me, "update_meal_schedule",
            new { slots = slots.Select(s => new { id = s.Id, name = s.Name, defaultTime = s.DefaultTime }).ToArray() });

        first.Values.ShouldBeEmpty();
        loss.Kind.ShouldBe(ToolLoss.Cleared);
        Json(loss).ShouldBe("""{"slots":["Lunch 12:00"]}""");
        Also(loss).ShouldBe("""{"slots":["Breakfast 08:00"]}""");
        kept.Values.ShouldBeEmpty();
        kept.Also.ShouldBeNull();
    }

    /// <summary>Hydration settings list only what changes, and a first save replaces nothing.</summary>
    [Fact]
    public async Task UpdateHydrationConfig_ListsTheValuesThatChange()
    {
        var me = $"loss-hydration-{_tag}";
        var first = await LossAsync(me, "update_hydration_config", new { dailyWaterTargetMl = 2000, glassSizeMl = 250, trackWaterIntake = false });
        await RunAsync(me, "update_hydration_config", new { dailyWaterTargetMl = 2000, glassSizeMl = 250, trackWaterIntake = false });

        var loss = await LossAsync(me, "update_hydration_config", new { dailyWaterTargetMl = 2500, glassSizeMl = 250, trackWaterIntake = true });
        var same = await LossAsync(me, "update_hydration_config", new { dailyWaterTargetMl = 2000, glassSizeMl = 250, trackWaterIntake = false });

        first.Values.ShouldBeEmpty();
        loss.Kind.ShouldBe(ToolLoss.Replaced);
        Json(loss).ShouldBe("""{"dailyWaterTargetMl":2000,"trackWaterIntake":false}""");
        same.Values.ShouldBeEmpty();
    }

    /// <summary>Reminder settings list only what changes, with times and the day as the tool takes them.</summary>
    [Fact]
    public async Task UpdateDietReminders_ListsTheValuesThatChange()
    {
        var me = $"loss-reminders-{_tag}";
        static object Reminders(bool on, int minutes, string time, string end, string day) => new
        {
            mealRemindersEnabled = on,
            mealReminderLeadTimeMinutes = minutes,
            mealMissedGraceMinutes = minutes,
            waterRemindersEnabled = on,
            waterReminderIntervalMinutes = minutes,
            waterWindowStart = time,
            waterWindowEnd = end,
            weeklySummaryEnabled = on,
            weeklySummaryDayOfWeek = day,
            weeklySummaryTimeOfDay = time,
            goalAlertsEnabled = on,
        };
        var first = await LossAsync(me, "update_diet_reminders", Reminders(true, 30, "08:00", "20:00", "Sunday"));
        await RunAsync(me, "update_diet_reminders", Reminders(true, 30, "08:00", "20:00", "Sunday"));

        var loss = await LossAsync(me, "update_diet_reminders", Reminders(false, 45, "09:30", "21:00", "Monday"));
        var same = await LossAsync(me, "update_diet_reminders", Reminders(true, 30, "08:00", "20:00", "Sunday"));

        first.Values.ShouldBeEmpty();
        loss.Kind.ShouldBe(ToolLoss.Replaced);
        Json(loss).ShouldBe(
            """{"mealRemindersEnabled":true,"mealReminderLeadTimeMinutes":30,"mealMissedGraceMinutes":30,"waterRemindersEnabled":true,"waterReminderIntervalMinutes":30,"waterWindowStart":"08:00","waterWindowEnd":"20:00","weeklySummaryEnabled":true,"weeklySummaryDayOfWeek":"Sunday","weeklySummaryTimeOfDay":"08:00","goalAlertsEnabled":true}""");
        same.Values.ShouldBeEmpty();
    }

    /// <summary>A deleted drink is described by its day, amount and note.</summary>
    [Fact]
    public async Task DeleteWaterIntake_ListsTheDrink()
    {
        var me = $"loss-water-{_tag}";
        await RunAsync(me, "log_water_intake", new { operationKey = $"other-{_tag}", date = "2026-11-05", amountMl = 100 });
        await RunAsync(me, "log_water_intake", new { operationKey = $"drink-{_tag}", date = "2026-11-05", amountMl = 250, note = "Tea" });
        var id = await DrinkAsync(me, 250);

        var loss = await LossAsync(me, "delete_water_intake", new { intakeId = id });

        loss.Kind.ShouldBe(ToolLoss.Deleted);
        Json(loss).ShouldBe("""{"date":"2026-11-05","amountMl":250,"note":"Tea"}""");
    }

    /// <summary>A deleted weigh-in is listed; logging a day again lists the old weight only when it changes.</summary>
    [Fact]
    public async Task WeightTools_ListTheSavedWeight()
    {
        var me = $"loss-weight-{_tag}";
        await RunAsync(me, "set_profile", new { heightCm = 180m });
        var first = await LossAsync(me, "log_weight", new { date = "2025-10-05", weightKg = 80m });
        await RunAsync(me, "log_weight", new { date = "2025-10-04", weightKg = 81m });
        await RunAsync(me, "log_weight", new { date = "2025-10-05", weightKg = 80.5m });
        var entries = await _mcp.Rest(me).GetFromJsonAsync<IReadOnlyList<WeightEntryDto>>("/api/v1/weight-entries", Ct);
        var id = entries!.Single(e => e.WeightKg == 80.5m).Id;

        var changed = await LossAsync(me, "log_weight", new { date = "2025-10-05", weightKg = 79m });
        var same = await LossAsync(me, "log_weight", new { date = "2025-10-05", weightKg = 80.504m });
        var asText = await LossAsync(me, "log_weight", new { date = "2025-10-05", weightKg = "79" });
        var deleted = await LossAsync(me, "delete_weight_entry", new { entryId = id });

        first.Values.ShouldBeEmpty();
        changed.Kind.ShouldBe(ToolLoss.Replaced);
        Json(changed).ShouldBe("""{"weightKg":80.5,"currentWeightKg":80.5}""");
        Json(asText).ShouldBe(Json(changed));
        same.Values.ShouldBeEmpty();
        deleted.Kind.ShouldBe(ToolLoss.Deleted);
        Json(deleted).ShouldBe("""{"date":"2025-10-05","weightKg":80.5}""");
        Also(deleted).ShouldBe("""{"currentWeightKg":80.5}""");
    }

    /// <summary>The current weight of the profile is listed only when the weigh-in changes it, as the tools do.</summary>
    [Fact]
    public async Task WeightTools_ListTheCurrentWeightWhenItChanges()
    {
        var me = $"loss-current-{_tag}";
        await RunAsync(me, "set_profile", new { heightCm = 180m });
        await RunAsync(me, "log_weight", new { date = "2025-10-05", weightKg = 80m });
        var only = (await WeighInsAsync(me)).Single().Id;

        var last = await LossAsync(me, "delete_weight_entry", new { entryId = only });
        var earlier = await LossAsync(me, "log_weight", new { date = "2025-10-04", weightKg = 82m });
        var newer = await LossAsync(me, "log_weight", new { date = "2025-10-06", weightKg = 79m });
        await RunAsync(me, "log_weight", new { date = "2025-10-04", weightKg = 82m });
        var old = (await WeighInsAsync(me)).Single(e => e.WeightKg == 82m).Id;
        var notCurrent = await LossAsync(me, "delete_weight_entry", new { entryId = old });

        last.Also.ShouldNotBeNull().Kind.ShouldBe(ToolLoss.Cleared);
        Json(last.Also).ShouldBe("""{"currentWeightKg":80}""");
        earlier.Values.ShouldBeEmpty();
        Json(newer).ShouldBe("""{"currentWeightKg":80}""");
        notCurrent.Also.ShouldBeNull();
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
        foreach (var tool in new[] { "override_meal", "reset_meal", "delete_planned_meal" })
            await Should.ThrowAsync<NotFoundException>(() => LossAsync(stranger, tool, new { mealId = meal.Id }));
    }

    /// <summary>Another person's drink and weigh-in are not found, like ones that do not exist.</summary>
    [Fact]
    public async Task ForeignLogEntries_CannotBeRead()
    {
        var (me, stranger) = ($"loss-log-{_tag}", $"loss-log-stranger-{_tag}");
        await RunAsync(me, "set_profile", new { heightCm = 180m });
        await RunAsync(me, "log_water_intake", new { operationKey = $"mine-{_tag}", date = "2026-11-05", amountMl = 250 });
        await RunAsync(me, "log_weight", new { date = "2025-10-05", weightKg = 80m });
        var drink = await DrinkAsync(me, 250);
        var weight = (await _mcp.Rest(me).GetFromJsonAsync<IReadOnlyList<WeightEntryDto>>("/api/v1/weight-entries", Ct))!.Single().Id;

        await Should.ThrowAsync<NotFoundException>(() => LossAsync(stranger, "delete_water_intake", new { intakeId = drink }));
        await Should.ThrowAsync<NotFoundException>(() => LossAsync(stranger, "delete_weight_entry", new { entryId = weight }));
    }

    private async Task<IReadOnlyList<WeightEntryDto>> WeighInsAsync(string subject)
        => (await _mcp.Rest(subject).GetFromJsonAsync<IReadOnlyList<WeightEntryDto>>("/api/v1/weight-entries", Ct))!;

    private static string Also(ToolLoss loss)
    {
        loss.Also.ShouldNotBeNull().Kind.ShouldBe(ToolLoss.Replaced);
        return Json(loss.Also);
    }

    private static object Eaten(Guid productId, decimal amount, string unit) => new { productId, amount, unit };

    private async Task<Guid> DrinkAsync(string subject, int amountMl)
        => (await _mcp.Rest(subject).GetFromJsonAsync<WaterIntakeListDto>("/api/v1/hydration/intake?date=2026-11-05", Ct))!
            .Entries.Single(e => e.AmountMl == amountMl).Id;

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
