namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>PUT /api/budget/recurring-expenses/{id}</c>.</summary>
/// <param name="ExpectedRevision">The revision the change is based on.</param>
/// <param name="AccountId">The envelope.</param>
/// <param name="Amount">Positive decimal string such as <c>"123.45"</c>.</param>
/// <param name="Category">Category code.</param>
/// <param name="FundingSource"><c>Individual</c> (default) or <c>HouseholdFunds</c>.</param>
/// <param name="PaidByPersonId">Who pays, in a shared envelope.</param>
/// <param name="ParticipantIds">Who shares the cost, in a shared envelope.</param>
/// <param name="Description">Optional note, at most 80 characters.</param>
/// <param name="Merchant">Optional merchant, at most 80 characters.</param>
/// <param name="EndsOn">The last possible date; no end when left out.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record UpdateRecurringExpenseRequest(
    int ExpectedRevision,
    Guid AccountId,
    string Amount,
    string Category,
    string? FundingSource = null,
    Guid? PaidByPersonId = null,
    IReadOnlyList<Guid>? ParticipantIds = null,
    string? Description = null,
    string? Merchant = null,
    DateOnly? EndsOn = null);
