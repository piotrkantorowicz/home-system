namespace Budget.Api;

using System.Text.Json.Serialization;
using Budget.Application.Common;

/// <summary>Body of <c>POST /api/budget/expenses/{id}/refunds</c>.</summary>
/// <param name="ClientRequestId">Idempotency key; reuse it when retrying the same submission.</param>
/// <param name="ExpectedRevision">The revision of the expense that was shown.</param>
/// <param name="Amount">Positive decimal string such as <c>"123.45"</c>, at most what is not refunded yet.</param>
/// <param name="ReceivedOn">When the money came back; not before the purchase.</param>
/// <param name="Note">Optional note, at most 80 characters.</param>
/// <param name="Lines">Amounts per category that add up to the amount; left out, the refund is divided in proportion.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record RecordRefundRequest(
    Guid ClientRequestId, int ExpectedRevision, string Amount, DateOnly ReceivedOn, string? Note = null, IReadOnlyList<ExpenseLineInput>? Lines = null);
