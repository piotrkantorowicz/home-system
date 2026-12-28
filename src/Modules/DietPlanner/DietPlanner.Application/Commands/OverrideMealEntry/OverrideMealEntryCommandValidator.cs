namespace DietPlanner.Application.Commands.OverrideMealEntry;

using Shared.Abstractions.Cqrs;

internal sealed class OverrideMealEntryCommandValidator : ICommandValidator<OverrideMealEntryCommand>
{
    public IEnumerable<ValidationError> Validate(OverrideMealEntryCommand command)
    {
        if (command.Id == Guid.Empty)
            yield return new ValidationError(nameof(command.Id), "Id is required.");

        if (command.PersonId == Guid.Empty)
            yield return new ValidationError(nameof(command.PersonId), "PersonId is required.");

        if (command.ActualRecipeId is null && command.ActualProducts.Count == 0)
            yield return new ValidationError(
                nameof(command.ActualProducts),
                "Override must include either a replacement recipe or at least one product.");

        if (command.ActualRecipeId == Guid.Empty)
            yield return new ValidationError(
                nameof(command.ActualRecipeId), "ActualRecipeId must not be empty.");

        foreach (ValidationError error in EatenProductRules.Validate(command.ActualProducts, nameof(command.ActualProducts)))
            yield return error;
    }
}
