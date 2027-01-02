namespace Budget.Application.Common;

/// <summary>What each entry of a recurring expense proposes, as sent by a client.</summary>
/// <param name="AccountId">The envelope.</param>
/// <param name="Amount">Positive decimal string.</param>
/// <param name="Category">Category code.</param>
/// <param name="FundingSource"><c>Individual</c> (default) or <c>HouseholdFunds</c>.</param>
/// <param name="PaidByPersonId">Who pays, for an individually funded expense in a shared envelope.</param>
/// <param name="ParticipantIds">Who shares the cost, for an individually funded expense in a shared envelope.</param>
/// <param name="Description">Optional short note.</param>
/// <param name="Merchant">Optional merchant.</param>
public sealed record RecurringTermsInput(
    Guid AccountId,
    string Amount,
    string Category,
    string? FundingSource,
    Guid? PaidByPersonId,
    IReadOnlyList<Guid>? ParticipantIds,
    string? Description,
    string? Merchant);
