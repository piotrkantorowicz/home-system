namespace Household.Application.Commands.RenameManagedMember;

using Shared.Abstractions.Cqrs;

internal sealed class RenameManagedMemberCommandValidator : ICommandValidator<RenameManagedMemberCommand>
{
    public IEnumerable<ValidationError> Validate(RenameManagedMemberCommand command)
    {
        if (string.IsNullOrWhiteSpace(command.DisplayName))
            yield return new ValidationError(nameof(command.DisplayName), "A name is required.");
    }
}
