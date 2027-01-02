namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>POST /api/budget/incomes</c>.</summary>
/// <param name="ClientRequestId">Idempotency key; reuse it when retrying the same submission.</param>
/// <param name="Amount">Positive decimal string such as <c>"123.45"</c>, at most two decimals.</param>
/// <param name="ReceivedOn">Date the money came in, <c>YYYY-MM-DD</c>.</param>
/// <param name="Source">Where it came from, 1–80 characters.</param>
/// <param name="Note">Optional note, at most 80 characters.</param>
/// <param name="Visibility"><c>Personal</c> (private, default) or <c>Household</c> (shared); cannot be changed after saving.</param>
/// <param name="OwnerPersonId">Private income only: the caller (default) or a managed member.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record CreateIncomeRequest(
    Guid ClientRequestId,
    string Amount,
    DateOnly ReceivedOn,
    string Source,
    string? Note = null,
    string? Visibility = null,
    Guid? OwnerPersonId = null);
