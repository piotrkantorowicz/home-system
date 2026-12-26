namespace DietPlanner.Application.Commands.CreateProduct;

using DietPlanner.Application.Households;
using DietPlanner.Application.OperationReceipts;
using DietPlanner.Domain;
using DietPlanner.Domain.Services;
using Shared.Abstractions.Cqrs;

internal sealed class CreateProductCommandValidator : ICommandValidator<CreateProductCommand>
{
    public IEnumerable<ValidationError> Validate(CreateProductCommand command)
    {
        if (string.IsNullOrWhiteSpace(command.Name))
            yield return new ValidationError(nameof(command.Name), "Name is required.");
        else if (command.Name.Length > InputLimits.NameLength)
            yield return new ValidationError(nameof(command.Name), $"Name must not exceed {InputLimits.NameLength} characters.");

        if (string.IsNullOrWhiteSpace(command.DefaultUnit))
            yield return new ValidationError(nameof(command.DefaultUnit), "DefaultUnit is required.");
        else if (!UnitConverter.IsValidUnit(command.DefaultUnit))
            yield return new ValidationError(
                nameof(command.DefaultUnit), $"DefaultUnit must be one of: {string.Join(", ", UnitConverter.GetSupportedUnits())}.");

        if (command.DefaultUnit is not null && UnitConverter.Canonical(command.DefaultUnit) == "piece"
            && command.GramPerPiece is null)
        {
            yield return new ValidationError(
                nameof(command.GramPerPiece), "GramPerPiece is required for a product measured in pieces.");
        }

        if (string.IsNullOrWhiteSpace(command.UserId))
            yield return new ValidationError(nameof(command.UserId), "UserId is required.");

        if (!VisibilityInput.IsValid(command.Visibility))
            yield return new ValidationError(nameof(command.Visibility), VisibilityInput.Error);

        foreach (ValidationError error in ProductNumberRules.Validate(
                     command.Calories, command.Protein, command.Carbs, command.Fat, command.Fiber, command.DensityGramsPerMl, command.GramPerPiece))
        {
            yield return error;
        }

        if (command.OperationKey is not null && !OperationKeyInput.IsValid(command.OperationKey))
            yield return new ValidationError(nameof(command.OperationKey), OperationKeyInput.Error);
    }
}
