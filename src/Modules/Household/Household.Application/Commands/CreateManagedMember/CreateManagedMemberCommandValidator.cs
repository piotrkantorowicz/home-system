namespace Household.Application.Commands.CreateManagedMember;

using Household.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class CreateManagedMemberCommandValidator : ICommandValidator<CreateManagedMemberCommand>
{
    public IEnumerable<ValidationError> Validate(CreateManagedMemberCommand command)
    {
        if (string.IsNullOrWhiteSpace(command.DisplayName))
            yield return new ValidationError(nameof(command.DisplayName), "A name is required.");

        if (command.Role == HouseholdRole.Owner)
            yield return new ValidationError(nameof(command.Role), "A managed member cannot be an owner.");

        if (command.Email?.Trim().Length > PersonEmail.MaxLength)
            yield return new ValidationError(nameof(command.Email), $"An email address has at most {PersonEmail.MaxLength} characters.");
    }
}
