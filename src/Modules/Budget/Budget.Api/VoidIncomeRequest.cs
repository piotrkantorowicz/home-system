namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>POST /api/budget/incomes/{id}/void</c>.</summary>
/// <param name="ClientRequestId">Idempotency key; reuse it when retrying.</param>
/// <param name="ExpectedRevision">The revision the client last saw.</param>
/// <param name="Reason">Short reason, 1–200 characters.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record VoidIncomeRequest(Guid ClientRequestId, int ExpectedRevision, string Reason);
