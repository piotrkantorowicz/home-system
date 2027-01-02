namespace Budget.Application.Commands.SkipRecurringEntry;

using Budget.Application.Common;
using Budget.Application.Queries.ListRecurringEntries;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="SkipRecurringEntryCommand"/>.</summary>
/// <param name="support">Loads and stores the record with the caller's access.</param>
/// <param name="clock">Current time.</param>
internal sealed class SkipRecurringEntryCommandHandler(RecurringMutationSupport support, TimeProvider clock)
    : ICommandHandler<SkipRecurringEntryCommand, RecurringEntryDto>
{
    /// <inheritdoc />
    public async Task<RecurringEntryDto> HandleAsync(SkipRecurringEntryCommand command, CancellationToken ct = default)
    {
        await support.ChangeAsync(
            command.AuthSubject, command.RecurringExpenseId,
            (recurring, actor) => recurring.Skip(command.DueOn, actor, clock.GetUtcNow().UtcDateTime), ct);
        return new RecurringEntryDto(command.RecurringExpenseId, command.DueOn, nameof(RecurringEntryStatus.Skipped), null);
    }
}
