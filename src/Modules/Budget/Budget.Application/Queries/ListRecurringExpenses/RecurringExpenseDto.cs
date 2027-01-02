namespace Budget.Application.Queries.ListRecurringExpenses;

/// <summary>A recurring expense: what each entry proposes, and its schedule.</summary>
/// <param name="Id">Identifier.</param>
/// <param name="AccountId">The envelope.</param>
/// <param name="Amount">Proposed amount, e.g. <c>42.50</c>.</param>
/// <param name="Category">Proposed category code.</param>
/// <param name="Description">Optional short note.</param>
/// <param name="Merchant">Optional merchant.</param>
/// <param name="FundingSource"><c>Individual</c> or <c>HouseholdFunds</c>.</param>
/// <param name="PaidByPersonId">Who pays; null for household funds.</param>
/// <param name="PaidByDisplayName">Name of who pays.</param>
/// <param name="Participants">Who shares the cost; empty for household funds and personal envelopes.</param>
/// <param name="Interval"><c>Month</c>, <c>Quarter</c> or <c>Year</c>.</param>
/// <param name="StartsOn">The first date.</param>
/// <param name="EndsOn">The last possible date; null for no end.</param>
/// <param name="PausedOn">Set while it is paused: no entry after this date.</param>
/// <param name="AddedByPersonId">Who added it.</param>
/// <param name="AddedByDisplayName">Name of who added it.</param>
/// <param name="Revision">Send it back with a change.</param>
/// <param name="CreatedAt">When it was added, UTC.</param>
public sealed record RecurringExpenseDto(
    Guid Id,
    Guid AccountId,
    string Amount,
    string Category,
    string? Description,
    string? Merchant,
    string FundingSource,
    Guid? PaidByPersonId,
    string? PaidByDisplayName,
    IReadOnlyList<RecurringParticipantDto> Participants,
    string Interval,
    DateOnly StartsOn,
    DateOnly? EndsOn,
    DateOnly? PausedOn,
    Guid AddedByPersonId,
    string AddedByDisplayName,
    int Revision,
    DateTime CreatedAt);
