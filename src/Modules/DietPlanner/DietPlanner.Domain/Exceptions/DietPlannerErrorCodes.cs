namespace DietPlanner.Domain.Exceptions;

/// <summary>
/// The <c>code</c> a Diet Planner problem response carries. The UI maps each one to a translated text, so a value is
/// part of the API contract.
/// </summary>
public static class DietPlannerErrorCodes
{
    /// <summary>A removed meal slot still has meal entries; their ids are under <c>errors.Slots</c>.</summary>
    public const string MealSlotInUse = "diet_planner.meal_slot_in_use";

    /// <summary>A recipe the request refers to is deleted or not visible to the caller; its id is under <c>resourceId</c>.</summary>
    public const string RecipeUnavailable = "diet_planner.recipe_unavailable";

    /// <summary>A product the request refers to is deleted or not visible to the caller; its id is under <c>resourceId</c>.</summary>
    public const string ProductUnavailable = "diet_planner.product_unavailable";
}
