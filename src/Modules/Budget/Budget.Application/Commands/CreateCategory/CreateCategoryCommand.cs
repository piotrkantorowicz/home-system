namespace Budget.Application.Commands.CreateCategory;

using Budget.Application.Queries.ListCategories;
using Shared.Abstractions.Cqrs;

/// <summary>Adds a category to the household's budget; owners and adults only. A repeated request fails on the name.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Name">Display name, 1–40 characters, not used by another active category.</param>
/// <param name="Icon">Icon name from the fixed list.</param>
/// <param name="Colour">Colour name from the fixed list.</param>
public sealed record CreateCategoryCommand(string AuthSubject, string Name, string Icon, string Colour) : ICommand<CategoryDto>;
