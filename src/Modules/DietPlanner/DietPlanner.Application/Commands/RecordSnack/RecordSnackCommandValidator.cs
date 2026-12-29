namespace DietPlanner.Application.Commands.RecordSnack;

using DietPlanner.Application.Commands.OverrideMealEntry;
using DietPlanner.Application.OperationReceipts;
using DietPlanner.Domain.Aggregates;
using Shared.Abstractions.Cqrs;

internal sealed class RecordSnackCommandValidator(TimeProvider clock) : ICommandValidator<RecordSnackCommand>
{
    public IEnumerable<ValidationError> Validate(RecordSnackCommand command)
    {
        if (command.PersonId == Guid.Empty)
            yield return new ValidationError(nameof(command.PersonId), "PersonId is required.");

        if (command.MealSlotId == Guid.Empty)
            yield return new ValidationError(nameof(command.MealSlotId), "MealSlotId is required.");

        if (MealEntry.IsFutureSnackDate(command.Date, clock.GetUtcNow().UtcDateTime))
            yield return new ValidationError(nameof(command.Date), "Date cannot be in the future.");

        if (command.Products.Count == 0)
            yield return new ValidationError(nameof(command.Products), "A snack needs at least one product.");

        foreach (ValidationError error in EatenProductRules.Validate(command.Products, nameof(command.Products)))
            yield return error;

        if (command.OperationKey is not null && !OperationKeyInput.IsValid(command.OperationKey))
            yield return new ValidationError(nameof(command.OperationKey), OperationKeyInput.Error);
    }
}
