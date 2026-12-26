namespace DietPlanner.Application.Commands.UpdateRecipe;

using DietPlanner.Application.Commands.CreateRecipe;
using DietPlanner.Application.Households;
using DietPlanner.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateRecipeCommandValidator : ICommandValidator<UpdateRecipeCommand>
{
    public IEnumerable<ValidationError> Validate(UpdateRecipeCommand command)
    {
        if (command.Id == Guid.Empty)
            yield return new ValidationError(nameof(command.Id), "Id is required.");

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
    }
}
