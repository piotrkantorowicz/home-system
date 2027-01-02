namespace Budget.Application.Commands.ConfirmRecurringEntry;

using Budget.Application.Common;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>Shape checks for <see cref="ConfirmRecurringEntryCommand"/>.</summary>
internal sealed class ConfirmRecurringEntryCommandValidator : ICommandValidator<ConfirmRecurringEntryCommand>
{
    /// <inheritdoc />
    public IEnumerable<ValidationError> Validate(ConfirmRecurringEntryCommand command)
    {
        if (command.ClientRequestId == Guid.Empty)
            yield return new ValidationError(nameof(command.ClientRequestId), "A client request ID is required.");
        if (command.Amount is not null && !Money.TryParsePositive(command.Amount, out _))
            yield return new ValidationError(nameof(command.Amount), RecurringShape.AmountMessage);
        if (command.Category is not null && !ExpenseCategoryCode.TryParse(command.Category, out _))
            yield return new ValidationError(nameof(command.Category), "Unknown category.");

        foreach (var error in RecurringShape.ValidateOptional(command.FundingSource, command.ParticipantIds, command.Description, command.Merchant))
            yield return error;
    }
}
