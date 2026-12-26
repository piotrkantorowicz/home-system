namespace DietPlanner.Application.Commands.CreateRecipe;

using DietPlanner.Application.Households;
using DietPlanner.Application.OperationReceipts;
using DietPlanner.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class CreateRecipeCommandValidator : ICommandValidator<CreateRecipeCommand>
{
    public IEnumerable<ValidationError> Validate(CreateRecipeCommand command)
    {
        if (string.IsNullOrWhiteSpace(command.Name))
            yield return new ValidationError(nameof(command.Name), "Name is required.");
        else if (command.Name.Length > InputLimits.NameLength)
            yield return new ValidationError(nameof(command.Name), $"Name must not exceed {InputLimits.NameLength} characters.");

        if (command.Servings <= 0)
            yield return new ValidationError(nameof(command.Servings), "Servings must be positive.");
        else if (command.Servings > InputLimits.MaxRecipeServings)
            yield return new ValidationError(nameof(command.Servings), $"Servings must not exceed {InputLimits.MaxRecipeServings}.");

        if (string.IsNullOrWhiteSpace(command.UserId))
            yield return new ValidationError(nameof(command.UserId), "UserId is required.");

        if (!VisibilityInput.IsValid(command.Visibility))
            yield return new ValidationError(nameof(command.Visibility), VisibilityInput.Error);

        foreach (var error in RecipeIngredientRules.Validate(command.Ingredients))
            yield return error;

        if (command.OperationKey is not null && !OperationKeyInput.IsValid(command.OperationKey))
            yield return new ValidationError(nameof(command.OperationKey), OperationKeyInput.Error);
    }
}
