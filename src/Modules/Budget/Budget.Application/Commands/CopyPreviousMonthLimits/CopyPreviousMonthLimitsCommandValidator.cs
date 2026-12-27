namespace Budget.Application.Commands.CopyPreviousMonthLimits;

using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class CopyPreviousMonthLimitsCommandValidator : ICommandValidator<CopyPreviousMonthLimitsCommand>
{
    public IEnumerable<ValidationError> Validate(CopyPreviousMonthLimitsCommand command)
    {
        if (!BudgetMonth.TryParse(command.Month, out _))
            yield return new ValidationError(nameof(command.Month), "Month must be YYYY-MM.");

        if (command.Scope?.Trim().ToLowerInvariant() is not ("shared" or "personal"))
            yield return new ValidationError(nameof(command.Scope), "Scope must be shared or personal.");
    }
}
