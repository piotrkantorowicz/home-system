namespace DietPlanner.Application.Commands.UpdateProduct;

using DietPlanner.Application.Commands.CreateProduct;
using DietPlanner.Application.Households;
using DietPlanner.Domain;
using DietPlanner.Domain.Services;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateProductCommandValidator : ICommandValidator<UpdateProductCommand>
{
    public IEnumerable<ValidationError> Validate(UpdateProductCommand command)
    {
        if (command.Id == Guid.Empty)
            yield return new ValidationError(nameof(command.Id), "Id is required.");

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

        foreach (ValidationError error in ProductNumberRules.Validate(
                     command.Calories, command.Protein, command.Carbs, command.Fat, command.Fiber, command.DensityGramsPerMl, command.GramPerPiece))
        {
            yield return error;
        }
    }
}
