namespace Budget.Application.Commands.RestoreCategory;

using Budget.Application.Common;
using Budget.Application.Queries.ListCategories;
using Shared.Abstractions.Cqrs;

internal sealed class RestoreCategoryCommandHandler(CategoryMutationSupport support) : ICommandHandler<RestoreCategoryCommand, CategoryDto>
{
    public Task<CategoryDto> HandleAsync(RestoreCategoryCommand command, CancellationToken ct = default)
        => support.ChangeAsync(command.AuthSubject, command.Code, category => category.Restore(command.ExpectedRevision), ct);
}
