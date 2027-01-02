namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>POST /api/budget/expenses/{id}/refunds/{refundId}/void</c>.</summary>
/// <param name="ExpectedRevision">The revision of the refund that was shown.</param>
/// <param name="Reason">Why, 1–200 characters.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record VoidRefundRequest(int ExpectedRevision, string Reason);
