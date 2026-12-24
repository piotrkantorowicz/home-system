namespace DietPlanner.Application.Commands.LogWeightEntry;

using DietPlanner.Domain;
using DietPlanner.Domain.Aggregates;
using Shared.Abstractions.Cqrs;

internal sealed class LogWeightEntryCommandValidator(TimeProvider clock) : ICommandValidator<LogWeightEntryCommand>
{
    public IEnumerable<ValidationError> Validate(LogWeightEntryCommand command)
    {
        if (command.PersonId == Guid.Empty)
            yield return new ValidationError(nameof(command.PersonId), "PersonId is required.");

        if (command.WeightKg is < InputLimits.MinWeightKg or > InputLimits.MaxWeightKg)
            yield return new ValidationError(
                nameof(command.WeightKg), $"WeightKg must be between {InputLimits.MinWeightKg} and {InputLimits.MaxWeightKg}.");

        if (WeightEntry.IsFutureDate(command.Date, clock.GetUtcNow().UtcDateTime))
            yield return new ValidationError(nameof(command.Date), "Date cannot be in the future.");
    }
}
