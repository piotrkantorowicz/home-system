namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>POST /api/budget/recurring-expenses/{id}/pause</c> and <c>/resume</c>.</summary>
/// <param name="ExpectedRevision">The revision the change is based on.</param>
/// <param name="Today">The user's own date.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record PauseRecurringExpenseRequest(
    int ExpectedRevision,
    [property: JsonRequired] DateOnly Today);
