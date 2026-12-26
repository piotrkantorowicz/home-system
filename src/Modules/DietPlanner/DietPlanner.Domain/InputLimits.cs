namespace DietPlanner.Domain;

/// <summary>
/// Limits on what a user may type in. The lengths are also the database column sizes.
/// The UI mirrors these in <c>modules/diet-planner/limits.ts</c>.
/// </summary>
public static class InputLimits
{
    /// <summary>Longest product or recipe name.</summary>
    public const int NameLength = 200;
    /// <summary>Longest meal slot name.</summary>
    public const int SlotNameLength = 100;
    /// <summary>Longest note on a drink.</summary>
    public const int WaterNoteLength = 500;
    /// <summary>Lowest body weight in kilograms.</summary>
    public const int MinWeightKg = 1;
    /// <summary>Highest body weight in kilograms.</summary>
    public const int MaxWeightKg = 600;
    /// <summary>Highest energy per 100 g; pure fat is about 900 kcal.</summary>
    public const int MaxCaloriesPer100g = 900;
    /// <summary>Highest protein, carbs, fat or fibre in grams per 100 g.</summary>
    public const int MaxMacroGramsPer100g = 100;
    /// <summary>Highest density in grams per millilitre; honey is about 1.4.</summary>
    public const int MaxDensityGramsPerMl = 10;
    /// <summary>Highest weight of one piece in grams.</summary>
    public const int MaxGramPerPiece = 100_000;
    /// <summary>Highest amount of an ingredient or an eaten product; <c>UnitConverter.MaxAmount</c> gives it per unit.</summary>
    public const int MaxAmountGrams = 100_000;
    /// <summary>Highest number of servings a recipe makes.</summary>
    public const int MaxRecipeServings = 1_000;
    /// <summary>Highest number of servings of one meal.</summary>
    public const int MaxMealServings = 50;
}
