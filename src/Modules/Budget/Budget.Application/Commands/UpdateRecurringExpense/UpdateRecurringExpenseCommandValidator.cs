namespace Budget.Application.Commands.UpdateRecurringExpense;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>Shape checks for <see cref="UpdateRecurringExpenseCommand"/>.</summary>
internal sealed class UpdateRecurringExpenseCommandValidator : ICommandValidator<UpdateRecurringExpenseCommand>
{
    /// <inheritdoc />
    public IEnumerable<ValidationError> Validate(UpdateRecurringExpenseCommand command)
        => RecurringShape.Validate(command.Terms).Concat(RecurringShape.ValidateRevision(command.ExpectedRevision));
}
