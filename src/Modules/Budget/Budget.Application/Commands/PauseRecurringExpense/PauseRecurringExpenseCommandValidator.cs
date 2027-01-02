namespace Budget.Application.Commands.PauseRecurringExpense;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>Shape checks for <see cref="PauseRecurringExpenseCommand"/>.</summary>
internal sealed class PauseRecurringExpenseCommandValidator : ICommandValidator<PauseRecurringExpenseCommand>
{
    /// <inheritdoc />
    public IEnumerable<ValidationError> Validate(PauseRecurringExpenseCommand command) => RecurringShape.ValidateRevision(command.ExpectedRevision);
}
