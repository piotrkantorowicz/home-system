namespace DietPlanner.Domain.Services;

/// <summary>
/// Normalises the free-text units users type (<c>g</c>, <c>grams</c>, <c>cup</c>, <c>pcs</c>, …) and
/// converts amounts to grams so nutrition can be derived from a product's per-100 g density.
/// Volumes need the product's grams-per-millilitre and pieces its grams-per-piece; when those are
/// unknown the converter assumes water density (1 g/ml) and 100 g per piece.
/// </summary>
public static class UnitConverter
{
    private static readonly Dictionary<string, string> UnitAliases = new(StringComparer.OrdinalIgnoreCase)
    {
        ["g"] = "g",
        ["gram"] = "g",
        ["grams"] = "g",
        ["kg"] = "kg",
        ["kilogram"] = "kg",
        ["kilograms"] = "kg",
        ["oz"] = "oz",
        ["ounce"] = "oz",
        ["ounces"] = "oz",
        ["lb"] = "lb",
        ["lbs"] = "lb",
        ["pound"] = "lb",
        ["pounds"] = "lb",
        ["ml"] = "ml",
        ["milliliter"] = "ml",
        ["milliliters"] = "ml",
        ["l"] = "l",
        ["liter"] = "l",
        ["liters"] = "l",
        ["cup"] = "cup",
        ["cups"] = "cup",
        ["tbsp"] = "tbsp",
        ["tablespoon"] = "tbsp",
        ["tablespoons"] = "tbsp",
        ["tsp"] = "tsp",
        ["teaspoon"] = "tsp",
        ["teaspoons"] = "tsp",
        ["fl oz"] = "fl oz",
        ["floz"] = "fl oz",
        ["piece"] = "piece",
        ["pieces"] = "piece",
        ["pcs"] = "piece",
        ["pc"] = "piece",
        ["unit"] = "piece",
        ["units"] = "piece",

        // Polish names. "szklanka" (250 ml) and "dag" have no matching factor, so they stay unsupported.
        ["gramy"] = "g",
        ["gramów"] = "g",
        ["kilogramy"] = "kg",
        ["kilogramów"] = "kg",
        ["mililitr"] = "ml",
        ["mililitry"] = "ml",
        ["mililitrów"] = "ml",
        ["litr"] = "l",
        ["litry"] = "l",
        ["litrów"] = "l",
        ["łyżka"] = "tbsp",
        ["łyżki"] = "tbsp",
        ["łyżek"] = "tbsp",
        ["łyżeczka"] = "tsp",
        ["łyżeczki"] = "tsp",
        ["łyżeczek"] = "tsp",
        ["sztuka"] = "piece",
        ["sztuki"] = "piece",
        ["sztuk"] = "piece",
        ["szt"] = "piece",
        ["szt."] = "piece"
    };

    private static readonly Dictionary<string, decimal> WeightToGrams = new()
    {
        ["g"] = 1m,
        ["kg"] = 1000m,
        ["oz"] = 28.3495m,
        ["lb"] = 453.592m
    };

    private static readonly Dictionary<string, decimal> VolumeToMl = new()
    {
        ["ml"] = 1m,
        ["l"] = 1000m,
        ["cup"] = 236.588m,
        ["tbsp"] = 14.787m,
        ["tsp"] = 4.929m,
        ["fl oz"] = 29.5735m
    };

    /// <summary>The canonical units as one text, for attributes, which only take constants.</summary>
    public const string SupportedUnitList = "g, kg, oz, lb, ml, l, cup, tbsp, tsp, fl oz, piece";

    /// <summary>Converts an amount in any supported unit to grams.</summary>
    /// <param name="amount">The quantity in <paramref name="unit"/>.</param>
    /// <param name="unit">A unit or alias. Writes reject unknown units; rows stored before that are still read, as grams.</param>
    /// <param name="densityGramsPerMl">The product's density, used for volume units; 1 g/ml when <see langword="null"/>.</param>
    /// <param name="gramPerPiece">The product's weight per piece, used for <c>piece</c>; 100 g when <see langword="null"/>.</param>
    /// <returns>The amount in grams.</returns>
    public static decimal ConvertToGrams(decimal amount, string unit, decimal? densityGramsPerMl, decimal? gramPerPiece)
    {
        var normalizedUnit = NormalizeUnit(unit);

        if (WeightToGrams.TryGetValue(normalizedUnit, out var weightFactor))
            return amount * weightFactor;

        if (VolumeToMl.TryGetValue(normalizedUnit, out var volumeFactor))
        {
            var ml = amount * volumeFactor;
            return ml * (densityGramsPerMl ?? 1.0m);
        }

        if (normalizedUnit == "piece")
            return amount * (gramPerPiece ?? 100m);

        return amount;
    }

    /// <summary>
    /// The highest amount a user may enter in a unit: <see cref="InputLimits.MaxAmountGrams"/>, with 1 g per ml and 100 g per piece.
    /// The SPA's <c>MAX_AMOUNT</c> (<c>units.ts</c>) mirrors it.
    /// </summary>
    /// <param name="unit">A unit or alias; an unknown one counts as grams.</param>
    public static decimal MaxAmount(string unit)
        => Math.Floor(InputLimits.MaxAmountGrams / ConvertToGrams(1m, unit, null, null));

    /// <summary>Whether the unit or alias is recognised (case-insensitive).</summary>
    /// <param name="unit">The value to check.</param>
    public static bool IsValidUnit(string unit)
        => UnitAliases.ContainsKey(unit);

    /// <summary>The canonical units; the SPA's unit list (<c>units.ts</c>) mirrors it.</summary>
    public static IEnumerable<string> GetSupportedUnits()
        => UnitAliases.Values.Distinct();

    /// <summary>The canonical spelling of a unit or alias; an unrecognised value is returned unchanged.</summary>
    /// <param name="unit">A unit or alias.</param>
    public static string Canonical(string unit)
        => UnitAliases.GetValueOrDefault(unit, unit);

    /// <summary>Classifies a unit as <c>weight</c>, <c>volume</c>, <c>piece</c> or <c>unknown</c>.</summary>
    /// <param name="unit">A unit or alias.</param>
    public static string GetUnitCategory(string unit)
    {
        var normalized = NormalizeUnit(unit);
        if (WeightToGrams.ContainsKey(normalized)) return "weight";
        if (VolumeToMl.ContainsKey(normalized)) return "volume";
        if (normalized == "piece") return "piece";
        return "unknown";
    }

    private static string NormalizeUnit(string unit)
        => UnitAliases.TryGetValue(unit, out var normalized) ? normalized : unit.ToLowerInvariant();
}
