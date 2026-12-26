namespace DietPlanner.Application.Commands.CreateProduct;

using DietPlanner.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>Upper limits shared by create and update, so a product cannot be edited into a state create rejects.</summary>
internal static class ProductNumberRules
{
    public static IEnumerable<ValidationError> Validate(
        decimal? calories, decimal? protein, decimal? carbs, decimal? fat, decimal? fiber, decimal? densityGramsPerMl, decimal? gramPerPiece)
    {
        if (calories > InputLimits.MaxCaloriesPer100g)
            yield return new ValidationError("Calories", $"Calories must not exceed {InputLimits.MaxCaloriesPer100g} kcal per 100 g.");

        foreach ((string field, decimal? value) in new[] { ("Protein", protein), ("Carbs", carbs), ("Fat", fat), ("Fiber", fiber) })
        {
            if (value > InputLimits.MaxMacroGramsPer100g)
                yield return new ValidationError(field, $"{field} must not exceed {InputLimits.MaxMacroGramsPer100g} g per 100 g.");
        }

        if (densityGramsPerMl > InputLimits.MaxDensityGramsPerMl)
            yield return new ValidationError("DensityGramsPerMl", $"DensityGramsPerMl must not exceed {InputLimits.MaxDensityGramsPerMl}.");

        if (gramPerPiece > InputLimits.MaxGramPerPiece)
            yield return new ValidationError("GramPerPiece", $"GramPerPiece must not exceed {InputLimits.MaxGramPerPiece}.");
    }
}
