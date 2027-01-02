namespace Budget.Application.Commands.CreateCategory;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

internal sealed class CreateCategoryCommandValidator : ICommandValidator<CreateCategoryCommand>
{
    public IEnumerable<ValidationError> Validate(CreateCategoryCommand command)
        => CategoryShape.Validate(command.Name, nameRequired: true, command.Icon, command.Colour);
}
