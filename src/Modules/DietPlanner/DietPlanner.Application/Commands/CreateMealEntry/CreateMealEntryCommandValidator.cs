namespace DietPlanner.Application.Commands.CreateMealEntry;

using DietPlanner.Application.OperationReceipts;
using DietPlanner.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class CreateMealEntryCommandValidator : ICommandValidator<CreateMealEntryCommand>
{
    public IEnumerable<ValidationError> Validate(CreateMealEntryCommand command)
    {
        if (command.PersonId == Guid.Empty)
            yield return new ValidationError(nameof(command.PersonId), "PersonId is required.");

        if (command.MealSlotId == Guid.Empty)
            yield return new ValidationError(nameof(command.MealSlotId), "MealSlotId is required.");

        if (command.RecipeId == Guid.Empty)
            yield return new ValidationError(nameof(command.RecipeId), "RecipeId is required.");

        if (command.Servings <= 0)
            yield return new ValidationError(nameof(command.Servings), "Servings must be positive.");
        else if (command.Servings > InputLimits.MaxMealServings)
            yield return new ValidationError(nameof(command.Servings), $"Servings must not exceed {InputLimits.MaxMealServings}.");

        if (command.OperationKey is not null && !OperationKeyInput.IsValid(command.OperationKey))
            yield return new ValidationError(nameof(command.OperationKey), OperationKeyInput.Error);
    }
}
