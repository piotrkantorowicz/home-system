namespace DietPlanner.Domain.Services;

/// <summary>
/// Picks the unit a product is summed in on the shopping list, so that one product gives one row whenever its amounts
/// can be converted. The choice depends on the product alone, never on the other meals: the unit is part of a tick's key.
/// </summary>
public static class ShoppingUnit
{
    private const string Gram = "g";
    private const string Millilitre = "ml";
    private const string Piece = "piece";

    /// <summary>Expresses an amount in the unit of the product's row. Nothing is assumed about an unknown density or piece weight.</summary>
    /// <param name="amount">The quantity in <paramref name="unit"/>.</param>
    /// <param name="unit">A unit or alias; an unrecognised one is kept as it is.</param>
    /// <param name="defaultUnit">The product's default unit, whose kind (weight, volume or piece) the row prefers.</param>
    /// <param name="densityGramsPerMl">Grams per millilitre, or <see langword="null"/> when unknown.</param>
    /// <param name="gramPerPiece">Grams per piece, or <see langword="null"/> when unknown.</param>
    /// <returns>The unrounded amount and its unit: <c>g</c>, <c>ml</c>, <c>piece</c>, or the unrecognised unit.</returns>
    public static (decimal Amount, string Unit) ToRow(
        decimal amount, string unit, string defaultUnit, decimal? densityGramsPerMl, decimal? gramPerPiece)
    {
        if (BaseOf(unit) is not { } own) return (amount, UnitConverter.Canonical(unit));

        // With one gram per millilitre and per piece, the converter only scales within the unit's own kind.
        decimal inOwn = UnitConverter.ConvertToGrams(amount, unit, 1m, 1m);
        foreach (string target in new[] { BaseOf(defaultUnit) ?? Gram, Gram })
        {
            if (target == own) return (inOwn, own);
            if (GramsPer(own) is { } from && GramsPer(target) is { } to) return (inOwn * from / to, target);
        }

        return (inOwn, own);

        decimal? GramsPer(string baseUnit) => baseUnit switch
        {
            Millilitre => densityGramsPerMl > 0 ? densityGramsPerMl : null,
            Piece => gramPerPiece > 0 ? gramPerPiece : null,
            _ => 1m
        };
    }

    private static string? BaseOf(string unit) => UnitConverter.GetUnitCategory(unit) switch
    {
        "weight" => Gram,
        "volume" => Millilitre,
        "piece" => Piece,
        _ => null
    };
}
