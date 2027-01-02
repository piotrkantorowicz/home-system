namespace Budget.Application.Queries.ListCategories;

/// <summary>A category of the household's budget.</summary>
/// <param name="Code">Stable key that expenses carry.</param>
/// <param name="Name">The household's name for it; <see langword="null"/> for a built-in category that keeps its translated name.</param>
/// <param name="Icon">Icon name from a fixed list.</param>
/// <param name="Colour">Colour name from a fixed list.</param>
/// <param name="IsArchived">Archived categories stay on old expenses and cannot be chosen for new ones.</param>
/// <param name="Revision">Send it back when changing the category; 0 for a built-in category nobody changed.</param>
public sealed record CategoryDto(string Code, string? Name, string Icon, string Colour, bool IsArchived, int Revision);
