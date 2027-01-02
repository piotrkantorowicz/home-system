namespace Budget.Application.Commands.CreateRecurringExpense;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>Shape checks for <see cref="CreateRecurringExpenseCommand"/>.</summary>
internal sealed class CreateRecurringExpenseCommandValidator : ICommandValidator<CreateRecurringExpenseCommand>
{
    /// <inheritdoc />
    public IEnumerable<ValidationError> Validate(CreateRecurringExpenseCommand command)
    {
        if (command.ClientRequestId == Guid.Empty)
            yield return new ValidationError(nameof(command.ClientRequestId), "A client request ID is required.");
        if (!RecurringShape.TryParseInterval(command.Interval, out _))
            yield return new ValidationError(nameof(command.Interval), "Interval must be Month, Quarter or Year.");

        foreach (var error in RecurringShape.Validate(command.Terms))
            yield return error;
    }
}
