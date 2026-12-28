namespace Investments.Application.Commands.RecordContribution;

using Investments.Application.Common;
using Shared.Abstractions.Cqrs;

internal sealed class RecordContributionCommandValidator : ICommandValidator<RecordContributionCommand>
{
    public IEnumerable<ValidationError> Validate(RecordContributionCommand command)
    {
        if (command.ClientRequestId == Guid.Empty)
            yield return new ValidationError(nameof(command.ClientRequestId), "A client request ID is required.");

        foreach (var error in ContributionFields.Validate(command.Direction, command.Amount, command.Note))
            yield return error;
    }
}
