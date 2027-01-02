namespace Budget.Application.Commands.UpdateIncome;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateIncomeCommandValidator : ICommandValidator<UpdateIncomeCommand>
{
    public IEnumerable<ValidationError> Validate(UpdateIncomeCommand command)
        => IncomeShape.ValidateValues(command.ClientRequestId, command.Amount, command.ReceivedOn, command.Source, command.Note)
            .Concat(IncomeShape.ValidateChange(command.ExpectedRevision, command.Reason));
}
