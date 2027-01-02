namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of the routes that archive and restore a category.</summary>
/// <param name="ExpectedRevision">The revision the client last saw; 0 for a built-in category nobody changed.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record CategoryRevisionRequest(int ExpectedRevision);
