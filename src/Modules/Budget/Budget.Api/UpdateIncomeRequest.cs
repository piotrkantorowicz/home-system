namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>PUT /api/budget/incomes/{id}</c>. Private or shared, and the owner, cannot be changed; sending them is a 400.</summary>
/// <param name="ClientRequestId">Idempotency key; reuse it when retrying the same submission.</param>
/// <param name="ExpectedRevision">The revision the client last saw.</param>
/// <param name="Reason">Short reason, 1–200 characters.</param>
/// <param name="Amount">Positive decimal string such as <c>"123.45"</c>.</param>
/// <param name="ReceivedOn">Date the money came in, <c>YYYY-MM-DD</c>.</param>
/// <param name="Source">Where it came from, 1–80 characters.</param>
/// <param name="Note">Optional note, at most 80 characters; omitted clears it.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record UpdateIncomeRequest(
    Guid ClientRequestId,
    int ExpectedRevision,
    string Reason,
    string Amount,
    DateOnly ReceivedOn,
    string Source,
    string? Note = null);
