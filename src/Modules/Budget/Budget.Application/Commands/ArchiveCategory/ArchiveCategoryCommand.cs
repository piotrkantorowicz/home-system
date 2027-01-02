namespace Budget.Application.Commands.ArchiveCategory;

using Budget.Application.Queries.ListCategories;
using Shared.Abstractions.Cqrs;

/// <summary>Takes a category out of new choices; expenses keep it. Owners and adults only.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="Code">The category.</param>
/// <param name="ExpectedRevision">The revision the caller last saw; a mismatch is a 409.</param>
public sealed record ArchiveCategoryCommand(string AuthSubject, string Code, int ExpectedRevision) : ICommand<CategoryDto>;
