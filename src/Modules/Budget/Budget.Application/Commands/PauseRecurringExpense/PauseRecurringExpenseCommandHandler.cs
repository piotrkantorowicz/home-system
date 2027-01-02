namespace Budget.Application.Commands.PauseRecurringExpense;

using Budget.Application.Common;
using Budget.Application.Queries.ListRecurringExpenses;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="PauseRecurringExpenseCommand"/>.</summary>
/// <param name="support">Loads and stores the record with the caller's access.</param>
/// <param name="clock">Current time.</param>
internal sealed class PauseRecurringExpenseCommandHandler(RecurringMutationSupport support, TimeProvider clock)
    : ICommandHandler<PauseRecurringExpenseCommand, RecurringExpenseDto>
{
    /// <inheritdoc />
    public Task<RecurringExpenseDto> HandleAsync(PauseRecurringExpenseCommand command, CancellationToken ct = default)
        => support.ChangeAsync(
            command.AuthSubject, command.RecurringExpenseId,
            (recurring, _) => recurring.Pause(command.ExpectedRevision, command.Today, clock.GetUtcNow().UtcDateTime), ct);
}
