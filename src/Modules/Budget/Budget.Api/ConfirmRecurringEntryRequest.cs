namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>POST /api/budget/recurring-expenses/{id}/entries/{dueOn}/confirm</c>.</summary>
/// <param name="ClientRequestId">Idempotency key; reuse it when retrying the same submission.</param>
/// <param name="AccountId">Another envelope for this time, one that the same people see.</param>
/// <param name="Amount">Another amount for this time.</param>
/// <param name="OccurredOn">Another purchase date.</param>
/// <param name="Category">Another category.</param>
/// <param name="FundingSource">Another way of paying. With it, or with a payer or participants, all three come from this body.</param>
/// <param name="PaidByPersonId">Another payer.</param>
/// <param name="ParticipantIds">Other participants.</param>
/// <param name="Description">Another note; an empty one leaves it out.</param>
/// <param name="Merchant">Another merchant; an empty one leaves it out.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record ConfirmRecurringEntryRequest(
    Guid ClientRequestId,
    Guid? AccountId = null,
    string? Amount = null,
    DateOnly? OccurredOn = null,
    string? Category = null,
    string? FundingSource = null,
    Guid? PaidByPersonId = null,
    IReadOnlyList<Guid>? ParticipantIds = null,
    string? Description = null,
    string? Merchant = null);
