namespace Budget.Application.Commands.CreateIncome;

using Budget.Application.Commands.CreateAccount;
using Budget.Application.Common;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class CreateIncomeCommandValidator : ICommandValidator<CreateIncomeCommand>
{
    public IEnumerable<ValidationError> Validate(CreateIncomeCommand command)
    {
        foreach (var error in IncomeShape.ValidateValues(command.ClientRequestId, command.Amount, command.ReceivedOn, command.Source, command.Note))
            yield return error;

        if (command.Visibility is null)
            yield break;

        if (!CreateAccountCommandValidator.TryParseVisibility(command.Visibility, out var visibility))
            yield return new ValidationError(nameof(command.Visibility), "Visibility must be Household or Personal.");
        else if (visibility == AccountVisibility.Household && command.OwnerPersonId is not null)
            yield return new ValidationError(nameof(command.OwnerPersonId), "Shared income has no owner.");
    }
}
