namespace Budget.Application.Commands.UpdateCategory;

using Budget.Application.Common;
using Budget.Application.Queries.ListCategories;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateCategoryCommandHandler(CategoryMutationSupport support) : ICommandHandler<UpdateCategoryCommand, CategoryDto>
{
    public Task<CategoryDto> HandleAsync(UpdateCategoryCommand command, CancellationToken ct = default)
        => support.ChangeAsync(
            command.AuthSubject, command.Code,
            category => category.Update(command.Name, command.Icon, command.Colour, command.ExpectedRevision), ct);
}
