namespace Budget.Application.Commands.SkipRecurringEntry;

using Budget.Application.Queries.ListRecurringEntries;
using Shared.Abstractions.Cqrs;

/// <summary>Leaves one entry of a recurring expense out. Repeating it changes nothing.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="RecurringExpenseId">The recurring expense.</param>
/// <param name="DueOn">The scheduled date.</param>
public sealed record SkipRecurringEntryCommand(string AuthSubject, Guid RecurringExpenseId, DateOnly DueOn) : ICommand<RecurringEntryDto>;
