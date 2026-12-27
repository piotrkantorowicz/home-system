namespace DietPlanner.Domain.ValueObjects;

/// <summary>
/// Absolute macronutrient totals for a concrete amount of food (a serving, a meal, a day) — as
/// opposed to <see cref="NutritionPer100g"/>, which is a product's density. Calories are kcal, the
/// rest are grams. Values are never <see langword="null"/>; unknown inputs contribute zero.
/// </summary>
/// <param name="Calories">Energy in kcal.</param>
/// <param name="Protein">Protein in grams.</param>
/// <param name="Carbs">Carbohydrates in grams.</param>
/// <param name="Fat">Fat in grams.</param>
/// <param name="Fiber">Fibre in grams.</param>
public sealed record NutritionInfo(
    decimal Calories,
    decimal Protein,
    decimal Carbs,
    decimal Fat,
    decimal Fiber)
{
    /// <summary>The additive identity — the starting point for summing servings.</summary>
    public static NutritionInfo Zero => new(0, 0, 0, 0, 0);

    /// <summary>Sums the two totals component by component.</summary>
    /// <param name="other">The totals to add.</param>
    /// <returns>A new instance; neither operand changes.</returns>
    public NutritionInfo Add(NutritionInfo other)
    {
        ArgumentNullException.ThrowIfNull(other);
        return new(
            Calories + other.Calories,
            Protein + other.Protein,
            Carbs + other.Carbs,
            Fat + other.Fat,
            Fiber + other.Fiber);
    }

    /// <summary>Takes the other totals away component by component.</summary>
    /// <param name="other">The totals to take away.</param>
    /// <returns>A new instance; neither operand changes.</returns>
    public NutritionInfo Subtract(NutritionInfo other)
    {
        ArgumentNullException.ThrowIfNull(other);
        return new(
            Calories - other.Calories,
            Protein - other.Protein,
            Carbs - other.Carbs,
            Fat - other.Fat,
            Fiber - other.Fiber);
    }

    /// <summary>Multiplies every component, e.g. when the number of servings changes.</summary>
    /// <param name="factor">What to multiply by.</param>
    /// <returns>A new instance.</returns>
    public NutritionInfo Scale(decimal factor)
        => new(Calories * factor, Protein * factor, Carbs * factor, Fat * factor, Fiber * factor);
}
