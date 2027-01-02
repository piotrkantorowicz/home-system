namespace Budget.Application.Commands.VoidIncome;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

internal sealed class VoidIncomeCommandValidator : ICommandValidator<VoidIncomeCommand>
{
    public IEnumerable<ValidationError> Validate(VoidIncomeCommand command)
    {
        if (command.ClientRequestId == Guid.Empty)
            yield return new ValidationError(nameof(command.ClientRequestId), "A client request ID is required.");

        foreach (var error in IncomeShape.ValidateChange(command.ExpectedRevision, command.Reason))
            yield return error;
    }
}
