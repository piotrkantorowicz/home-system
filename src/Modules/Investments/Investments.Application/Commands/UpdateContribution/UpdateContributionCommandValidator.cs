namespace Investments.Application.Commands.UpdateContribution;

using Investments.Application.Common;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateContributionCommandValidator : ICommandValidator<UpdateContributionCommand>
{
    public IEnumerable<ValidationError> Validate(UpdateContributionCommand command)
        => ContributionFields.Validate(command.Direction, command.Amount, command.Note);
}
