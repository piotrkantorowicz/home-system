namespace Budget.Application.Common;

using Budget.Application.Queries.ListRecurringExpenses;

/// <summary>A recurring expense as read from the database, before names are refreshed and the amount is formatted.</summary>
internal sealed record RecurringExpenseRow(
    Guid Id, Guid AccountId, decimal Amount, string Category, string? Description, string? Merchant, string FundingSource,
    Guid? PaidByPersonId, string? PaidByDisplayName, List<RecurringParticipantDto> Participants, string Interval,
    DateOnly StartsOn, DateOnly? EndsOn, DateOnly? PausedOn, Guid AddedByPersonId, string AddedByDisplayName, int Revision, DateTime CreatedAt);
