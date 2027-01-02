namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>POST /api/budget/plans/{month}/copy-previous</c>.</summary>
/// <param name="Scope"><c>shared</c> or <c>personal</c>, as in the monthly summary.</param>
/// <param name="OwnerPersonId">With the personal scope, a managed member; omit for the caller's own plan.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record CopyPlanRequest(string Scope, Guid? OwnerPersonId = null);
