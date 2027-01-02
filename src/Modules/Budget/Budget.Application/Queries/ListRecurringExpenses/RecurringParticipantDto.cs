namespace Budget.Application.Queries.ListRecurringExpenses;

/// <summary>Somebody who shares the cost of each entry.</summary>
/// <param name="PersonId">The person.</param>
/// <param name="PersonDisplayName">Current name, or the stored one when they left.</param>
public sealed record RecurringParticipantDto(Guid PersonId, string PersonDisplayName);
