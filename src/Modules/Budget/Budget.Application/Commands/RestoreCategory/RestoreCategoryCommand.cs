namespace Budget.Application.Commands.RestoreCategory;

using Budget.Application.Queries.ListCategories;
using Shared.Abstractions.Cqrs;

/// <summary>Makes an archived category available again; its name must be free. Owners and adults only.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Code">The category.</param>
/// <param name="ExpectedRevision">The revision the caller last saw; a mismatch is a 409.</param>
public sealed record RestoreCategoryCommand(string AuthSubject, string Code, int ExpectedRevision) : ICommand<CategoryDto>;
