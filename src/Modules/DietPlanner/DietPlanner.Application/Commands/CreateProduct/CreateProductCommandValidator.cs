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
            && command.GramPerPiece is not > 0)
        {
            yield return new ValidationError(
                nameof(command.GramPerPiece), "GramPerPiece is required for a product measured in pieces.");
        }

        if (string.IsNullOrWhiteSpace(command.UserId))
            yield return new ValidationError(nameof(command.UserId), "UserId is required.");

        if (!VisibilityInput.IsValid(command.Visibility))
            yield return new ValidationError(nameof(command.Visibility), VisibilityInput.Error);

        if (command.Calories is < 0)
            yield return new ValidationError(nameof(command.Calories), "Calories must be non-negative.");

        foreach (ValidationError error in ProductNumberRules.Validate(
                     command.Calories, command.Protein, command.Carbs, command.Fat, command.Fiber, command.DensityGramsPerMl, command.GramPerPiece))
        {
            yield return error;
        }

        if (command.Protein is < 0)
            yield return new ValidationError(nameof(command.Protein), "Protein must be non-negative.");

        if (command.Carbs is < 0)
            yield return new ValidationError(nameof(command.Carbs), "Carbs must be non-negative.");

        if (command.Fat is < 0)
            yield return new ValidationError(nameof(command.Fat), "Fat must be non-negative.");

        if (command.Fiber is < 0)
            yield return new ValidationError(nameof(command.Fiber), "Fiber must be non-negative.");

        if (command.OperationKey is not null && !OperationKeyInput.IsValid(command.OperationKey))
            yield return new ValidationError(nameof(command.OperationKey), OperationKeyInput.Error);
    }
}
