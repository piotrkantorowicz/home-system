namespace DietPlanner.Application.Commands.OverrideMealEntry;

using DietPlanner.Domain.Services;
using Shared.Abstractions.Cqrs;

/// <summary>Rules for the lines of products eaten, shared by a meal override and a snack.</summary>
internal static class EatenProductRules
{
    /// <summary>Reports every line without a product, a positive amount within the limit, or a known unit.</summary>
    /// <param name="products">The lines.</param>
    /// <param name="field">Name of the list in the command; the errors are reported below it.</param>
    public static IEnumerable<ValidationError> Validate(IReadOnlyList<ActualProductInput> products, string field)
    {
        for (var i = 0; i < products.Count; i++)
        {
            ActualProductInput product = products[i];

            if (product.ProductId == Guid.Empty)
                yield return new ValidationError(
                    $"{field}[{i}].ProductId", "ProductId is required.");

            if (product.Amount <= 0)
                yield return new ValidationError(
                    $"{field}[{i}].Amount", "Amount must be positive.");
            else if (product.Unit is not null && product.Amount > UnitConverter.MaxAmount(product.Unit))
                yield return new ValidationError(
                    $"{field}[{i}].Amount", $"Amount must not exceed {UnitConverter.MaxAmount(product.Unit)} {product.Unit}.");

            if (string.IsNullOrWhiteSpace(product.Unit))
                yield return new ValidationError(
                    $"{field}[{i}].Unit", "Unit is required.");
            else if (!UnitConverter.IsValidUnit(product.Unit))
                yield return new ValidationError(
                    $"{field}[{i}].Unit", $"Unit must be one of: {string.Join(", ", UnitConverter.GetSupportedUnits())}.");
        }
    }
}
