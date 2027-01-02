namespace Budget.Application.Commands.ArchiveCategory;

using Budget.Application.Common;
using Budget.Application.Queries.ListCategories;
using Shared.Abstractions.Cqrs;

internal sealed class ArchiveCategoryCommandHandler(CategoryMutationSupport support) : ICommandHandler<ArchiveCategoryCommand, CategoryDto>
{
    public Task<CategoryDto> HandleAsync(ArchiveCategoryCommand command, CancellationToken ct = default)
        => support.ChangeAsync(command.AuthSubject, command.Code, category => category.Archive(command.ExpectedRevision), ct);
}
