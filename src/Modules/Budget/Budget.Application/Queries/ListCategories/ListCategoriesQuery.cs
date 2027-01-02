namespace Budget.Application.Queries.ListCategories;

using Shared.Abstractions.Cqrs;

/// <summary>Every category of the caller's budget, archived ones included: the built-in ones first, then the added ones, oldest first.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
public sealed record ListCategoriesQuery(string AuthSubject) : IQuery<IReadOnlyList<CategoryDto>>;
