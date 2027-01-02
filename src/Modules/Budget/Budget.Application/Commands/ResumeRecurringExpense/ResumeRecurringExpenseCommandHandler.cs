namespace Budget.Application.Commands.ResumeRecurringExpense;

using Budget.Application.Common;
using Budget.Application.Queries.ListRecurringExpenses;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="ResumeRecurringExpenseCommand"/>.</summary>
/// <param name="support">Loads and stores the record with the caller's access.</param>
/// <param name="clock">Current time.</param>
internal sealed class ResumeRecurringExpenseCommandHandler(RecurringMutationSupport support, TimeProvider clock)
    : ICommandHandler<ResumeRecurringExpenseCommand, RecurringExpenseDto>
{
    /// <inheritdoc />
    public Task<RecurringExpenseDto> HandleAsync(ResumeRecurringExpenseCommand command, CancellationToken ct = default)
        => support.ChangeAsync(
            command.AuthSubject, command.RecurringExpenseId,
            (recurring, actor) => recurring.Resume(command.ExpectedRevision, command.Today, actor, clock.GetUtcNow().UtcDateTime), ct);
}
