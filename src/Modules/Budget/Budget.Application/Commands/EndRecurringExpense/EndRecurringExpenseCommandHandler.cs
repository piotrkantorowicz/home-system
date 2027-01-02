namespace Budget.Application.Commands.EndRecurringExpense;

using Budget.Application.Common;
using Budget.Application.Queries.ListRecurringExpenses;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="EndRecurringExpenseCommand"/>.</summary>
/// <param name="support">Loads and stores the record with the caller's access.</param>
internal sealed class EndRecurringExpenseCommandHandler(RecurringMutationSupport support)
    : ICommandHandler<EndRecurringExpenseCommand, RecurringExpenseDto>
{
    /// <inheritdoc />
    public Task<RecurringExpenseDto> HandleAsync(EndRecurringExpenseCommand command, CancellationToken ct = default)
        => support.ChangeAsync(
            command.AuthSubject, command.RecurringExpenseId,
            (recurring, _) => recurring.End(command.ExpectedRevision, command.EndsOn), ct);
}
