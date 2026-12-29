namespace DietPlanner.Application.ImportPlanning;

/// <summary>
/// Which finding an import issue is. The names are part of the API: the UI has a text for each one it can show
/// (<c>import_wizard.issues</c> in the diet planner's locales).
/// </summary>
internal enum ImportIssueCode
{
    /// <summary>A product has no name.</summary>
    ProductNameMissing,

    /// <summary>A product's name is longer than allowed.</summary>
    ProductNameTooLong,

    /// <summary>A nutrition value of a product is below zero.</summary>
    ProductValueNegative,

    /// <summary>A number of a product is above its limit.</summary>
    ProductValueTooHigh,

    /// <summary>A density or a weight per piece is zero or less.</summary>
    ProductValueNotPositive,

    /// <summary>A product has a unit that the app does not know.</summary>
    ProductUnitUnsupported,

    /// <summary>A new product is measured in pieces, without a weight per piece.</summary>
    ProductPieceWeightMissing,

    /// <summary>The file defines a product twice; the last definition counts.</summary>
    ProductRepeated,

    /// <summary>An ingredient's product is neither in the file nor in the catalog.</summary>
    ProductNotFound,

    /// <summary>Several products of the catalog have the name; the oldest is used.</summary>
    ProductAmbiguous,

    /// <summary>The catalog has the product, and it is the same.</summary>
    ProductReused,

    /// <summary>The catalog has the product with other values, which stay.</summary>
    ProductReusedUnchanged,

    /// <summary>A recipe has no name.</summary>
    RecipeNameMissing,

    /// <summary>A recipe's name is longer than allowed.</summary>
    RecipeNameTooLong,

    /// <summary>A recipe makes zero servings or less.</summary>
    RecipeServingsNotPositive,

    /// <summary>A recipe makes more servings than allowed.</summary>
    RecipeServingsTooHigh,

    /// <summary>A recipe's preparation time is below zero.</summary>
    RecipePrepTimeNegative,

    /// <summary>A recipe has no ingredients.</summary>
    RecipeWithoutIngredients,

    /// <summary>The file defines a recipe twice; the last definition counts.</summary>
    RecipeRepeated,

    /// <summary>A meal's recipe is neither in the file nor in the catalog.</summary>
    RecipeNotFound,

    /// <summary>Several recipes of the catalog have the name; the oldest is used.</summary>
    RecipeAmbiguous,

    /// <summary>The catalog has the recipe, and it is the same.</summary>
    RecipeReused,

    /// <summary>The catalog has the recipe with other contents, which stay.</summary>
    RecipeReusedUnchanged,

    /// <summary>A new recipe contains a private product, so it becomes private.</summary>
    RecipePrivate,

    /// <summary>An ingredient line names no product.</summary>
    IngredientNameMissing,

    /// <summary>An ingredient has no amount (strict).</summary>
    IngredientAmountMissing,

    /// <summary>An ingredient has no amount, so a default one is used.</summary>
    IngredientAmountAssumed,

    /// <summary>An ingredient's amount is zero or less.</summary>
    IngredientAmountNotPositive,

    /// <summary>An ingredient's amount is above the limit of its unit.</summary>
    IngredientAmountTooHigh,

    /// <summary>An ingredient has no unit.</summary>
    IngredientUnitMissing,

    /// <summary>An ingredient has a unit that the app does not know.</summary>
    IngredientUnitUnsupported,

    /// <summary>A recipe lists a product twice.</summary>
    IngredientRepeated,

    /// <summary>The person has no meal schedule (strict).</summary>
    ScheduleMissing,

    /// <summary>The person has no meal schedule, so a default one is created.</summary>
    ScheduleCreated,

    /// <summary>The schedule has no room for the slot that unknown meal types need.</summary>
    ScheduleFull,

    /// <summary>The plan covers more days than allowed (strict).</summary>
    ScheduleTooLong,

    /// <summary>A day's date cannot be read.</summary>
    DateInvalid,

    /// <summary>A meal has zero servings or less.</summary>
    MealServingsNotPositive,

    /// <summary>A meal has more servings than allowed.</summary>
    MealServingsTooHigh,

    /// <summary>A meal's type matches no slot (strict).</summary>
    MealTypeUnknown,

    /// <summary>A meal's type matches no slot, so the meal goes to the slot for the rest.</summary>
    MealTypeMovedToOther,

    /// <summary>A meal names no recipe.</summary>
    MealRecipeMissing,

    /// <summary>The diary already has a meal in the slot (strict).</summary>
    SlotOccupied,

    /// <summary>The diary already has a meal in the slot, and the imported one is added to it.</summary>
    SlotOccupiedAddsMeal,

    /// <summary>The file plans two meals in one slot (strict).</summary>
    SlotPlannedTwice,

    /// <summary>The file has more products than allowed (strict).</summary>
    TooManyProducts,

    /// <summary>The file has more recipes than allowed (strict).</summary>
    TooManyRecipes,

    /// <summary>The file has more meals than allowed (strict).</summary>
    TooManyMeals,

    /// <summary>A recipe has more ingredients than allowed (strict).</summary>
    TooManyIngredients,
}
