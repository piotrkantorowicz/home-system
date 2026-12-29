namespace DietPlanner.Application.Queries.GetMealEntries;

using DietPlanner.Application.Images;

/// <summary>
/// A planned meal, or a snack without a recipe, with its slot and recipe resolved, its completion state, and the macros it contributes — from the planned recipe, or from the override when the entry is modified.
/// </summary>
/// <param name="Id">Identifier of the entry.</param>
/// <param name="PersonId">Household member the meal is planned for.</param>
/// <param name="PersonName">Display name of that member, or <see langword="null"/> when the caller has no household.</param>
/// <param name="Date">Calendar day of the meal.</param>
/// <param name="MealSlotId">Slot of the user's schedule.</param>
/// <param name="MealSlotName">Display name of the slot.</param>
/// <param name="MealSlotDefaultTime">The slot's default time of day.</param>
/// <param name="MealSlotSortOrder">The slot's position in the schedule.</param>
/// <param name="RecipeId">The planned recipe; <see langword="null"/> for a snack, which is always <c>Modified</c> and has products only.</param>
/// <param name="RecipeName">Display name of the planned recipe; "Private recipe" when <paramref name="RecipeHidden"/>, <see langword="null"/> for a snack.</param>
/// <param name="Servings">Servings of the planned recipe; without meaning for a snack.</param>
/// <param name="Notes">Optional free-text note.</param>
/// <param name="MealTime">Time overriding the slot default, if set.</param>
/// <param name="SequenceOrder">Ordering among entries in the same slot, if set.</param>
/// <param name="CreatedAt">Creation time, UTC.</param>
/// <param name="Status"><c>Planned</c>, <c>Done</c> or <c>Modified</c>.</param>
/// <param name="ActualRecipe">Replacement recipe recorded by an override, if any.</param>
/// <param name="ActualProducts">Products recorded by an override; empty unless modified.</param>
/// <param name="Calories">Energy this entry contributes, kcal.</param>
/// <param name="Protein">Protein this entry contributes, grams.</param>
/// <param name="Carbs">Carbohydrates this entry contributes, grams.</param>
/// <param name="Fat">Fat this entry contributes, grams.</param>
/// <param name="Fiber">Fibre this entry contributes, grams.</param>
/// <param name="RecipeImage">Photo metadata of the planned recipe; <see langword="null"/> without a photo or when the caller may not see the recipe.</param>
/// <param name="RecipeHidden">The planned recipe is another person's private one, so the caller gets no name and cannot open it.</param>
/// <param name="RecipeDeleted">The planned recipe was deleted since, so nobody can plan it again; the meal keeps its name and figures.</param>
/// <param name="RecipeAvailable">Whether the caller can open the recipe and plan it again: it is not deleted, and it is shared with them. False for a snack.</param>
/// <param name="PlannedCalories">Energy of the meal as planned, kcal; differs from <paramref name="Calories"/> only when modified, and is zero for a snack.</param>
public sealed record MealEntryDto(
    Guid Id,
    Guid PersonId,
    string? PersonName,
    DateOnly Date,
    Guid MealSlotId,
    string MealSlotName,
    TimeOnly MealSlotDefaultTime,
    int MealSlotSortOrder,
    Guid? RecipeId,
    string? RecipeName,
    decimal Servings,
    string? Notes,
    TimeOnly? MealTime,
    int? SequenceOrder,
    DateTime CreatedAt,
    string Status,
    ActualRecipeDto? ActualRecipe,
    IReadOnlyList<ActualProductDto> ActualProducts,
    decimal Calories,
    decimal Protein,
    decimal Carbs,
    decimal Fat,
    decimal Fiber,
    RecipeImageDto? RecipeImage,
    bool RecipeHidden,
    bool RecipeDeleted,
    bool RecipeAvailable,
    decimal PlannedCalories);

/// <summary>
/// The recipe eaten instead of the planned one.
/// </summary>
/// <param name="Id">Identifier of the recipe.</param>
/// <param name="Name">Display name; "Private recipe" when <paramref name="Hidden"/>.</param>
/// <param name="Image">Photo metadata; <see langword="null"/> without a photo or when the caller may not see the recipe.</param>
/// <param name="Hidden">Another person's private recipe, so the caller gets no name and cannot open it.</param>
/// <param name="Available">Whether the caller can open the recipe: it is not deleted, and it is shared with them.</param>
public sealed record ActualRecipeDto(Guid Id, string Name, RecipeImageDto? Image, bool Hidden, bool Available);

/// <summary>
/// A product actually eaten as part of a modified meal.
/// </summary>
/// <param name="Id">Identifier of the override line.</param>
/// <param name="ProductId">The product.</param>
/// <param name="ProductName">Display name of the product; "Private product" when <paramref name="Hidden"/>.</param>
/// <param name="Amount">Quantity in <paramref name="Unit"/>.</param>
/// <param name="Unit">Unit of the amount.</param>
/// <param name="Hidden">Another person's private product, so the caller gets no name.</param>
public sealed record ActualProductDto(
    Guid Id, Guid ProductId, string ProductName, decimal Amount, string Unit, bool Hidden);
