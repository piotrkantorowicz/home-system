namespace Budget.Application.Commands.UpdateCategory;

using Budget.Application.Queries.ListCategories;
using Shared.Abstractions.Cqrs;

/// <summary>Renames a category or changes its icon or colour; owners and adults only.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Code">The category.</param>
/// <param name="ExpectedRevision">The revision the caller last saw, 0 for a built-in category nobody changed; a mismatch is a 409.</param>
/// <param name="Name">New name; blank gives a built-in category its translated name back.</param>
/// <param name="Icon">Icon name from the fixed list.</param>
/// <param name="Colour">Colour name from the fixed list.</param>
public sealed record UpdateCategoryCommand(string AuthSubject, string Code, int ExpectedRevision, string? Name, string Icon, string Colour)
    : ICommand<CategoryDto>;
