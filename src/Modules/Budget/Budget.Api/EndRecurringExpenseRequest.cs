namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>POST /api/budget/recurring-expenses/{id}/end</c>.</summary>
/// <param name="ExpectedRevision">The revision the change is based on.</param>
/// <param name="EndsOn">The last possible date.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record EndRecurringExpenseRequest(
    int ExpectedRevision,
    [property: JsonRequired] DateOnly EndsOn);
