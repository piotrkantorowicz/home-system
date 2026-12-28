namespace DietPlanner.Application.Commands.UpdateSnack;

using DietPlanner.Application.Commands.OverrideMealEntry;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateSnackCommandValidator : ICommandValidator<UpdateSnackCommand>
{
    public IEnumerable<ValidationError> Validate(UpdateSnackCommand command)
    {
        if (command.Id == Guid.Empty)
            yield return new ValidationError(nameof(command.Id), "Id is required.");

        if (command.PersonId == Guid.Empty)
            yield return new ValidationError(nameof(command.PersonId), "PersonId is required.");

        if (command.MealSlotId == Guid.Empty)
            yield return new ValidationError(nameof(command.MealSlotId), "MealSlotId is required.");

        if (command.Products.Count == 0)
            yield return new ValidationError(nameof(command.Products), "A snack needs at least one product.");

        foreach (ValidationError error in EatenProductRules.Validate(command.Products, nameof(command.Products)))
            yield return error;
    }
}
