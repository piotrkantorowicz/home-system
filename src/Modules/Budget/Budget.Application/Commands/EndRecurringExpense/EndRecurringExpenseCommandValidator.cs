namespace Budget.Application.Commands.EndRecurringExpense;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>Shape checks for <see cref="EndRecurringExpenseCommand"/>.</summary>
internal sealed class EndRecurringExpenseCommandValidator : ICommandValidator<EndRecurringExpenseCommand>
{
    /// <inheritdoc />
    public IEnumerable<ValidationError> Validate(EndRecurringExpenseCommand command) => RecurringShape.ValidateRevision(command.ExpectedRevision);
}
