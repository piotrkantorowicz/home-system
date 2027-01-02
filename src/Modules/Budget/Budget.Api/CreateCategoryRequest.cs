namespace Budget.Api;

using System.Text.Json.Serialization;

/// <summary>Body of <c>POST /api/budget/categories</c>.</summary>
/// <param name="Name">Display name, 1–40 characters. Everybody who uses the budget sees it.</param>
/// <param name="Icon">Icon name from the fixed list.</param>
/// <param name="Colour">Colour name from the fixed list.</param>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record CreateCategoryRequest(string Name, string Icon, string Colour);
