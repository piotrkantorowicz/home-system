namespace Budget.Application.Commands.CopyPreviousMonthPlan;

using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class CopyPreviousMonthPlanCommandValidator : ICommandValidator<CopyPreviousMonthPlanCommand>
{
    public IEnumerable<ValidationError> Validate(CopyPreviousMonthPlanCommand command)
    {
        if (!BudgetMonth.TryParse(command.Month, out _))
            yield return new ValidationError(nameof(command.Month), "Month must be YYYY-MM.");

        if (command.Scope?.Trim().ToLowerInvariant() is not ("shared" or "personal"))
            yield return new ValidationError(nameof(command.Scope), "Scope must be shared or personal.");
    }
}
