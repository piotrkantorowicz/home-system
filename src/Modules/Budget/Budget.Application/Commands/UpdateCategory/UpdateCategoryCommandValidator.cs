namespace Budget.Application.Commands.UpdateCategory;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateCategoryCommandValidator : ICommandValidator<UpdateCategoryCommand>
{
    // Whether a blank name is allowed depends on the category, so the aggregate decides that.
    public IEnumerable<ValidationError> Validate(UpdateCategoryCommand command)
        => CategoryShape.Validate(command.Name, nameRequired: false, command.Icon, command.Colour);
}
