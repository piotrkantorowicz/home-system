namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>PUT /api/budget/categories/{code}</c>; replaces all three values.</summary>
/// <param name="Name">New name, at most 40 characters; empty gives a built-in category its translated name back.</param>
/// <param name="Icon">Icon name from the fixed list.</param>
/// <param name="Colour">Colour name from the fixed list.</param>
/// <param name="ExpectedRevision">The revision the client last saw; 0 for a built-in category nobody changed.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record UpdateCategoryRequest(string? Name, string Icon, string Colour, int ExpectedRevision);
