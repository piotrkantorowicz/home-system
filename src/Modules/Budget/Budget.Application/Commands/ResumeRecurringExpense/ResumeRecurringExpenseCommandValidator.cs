namespace Budget.Application.Commands.ResumeRecurringExpense;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>Shape checks for <see cref="ResumeRecurringExpenseCommand"/>.</summary>
internal sealed class ResumeRecurringExpenseCommandValidator : ICommandValidator<ResumeRecurringExpenseCommand>
{
    /// <inheritdoc />
    public IEnumerable<ValidationError> Validate(ResumeRecurringExpenseCommand command) => RecurringShape.ValidateRevision(command.ExpectedRevision);
}
