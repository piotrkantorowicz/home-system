namespace Budget.Application.Commands.SaveMonthlyPlan;

using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class SaveMonthlyPlanCommandValidator : ICommandValidator<SaveMonthlyPlanCommand>
{
    private const string AmountMessage = "Amount must be a number with at most two decimals, from 0 to 9999999999.99.";

    public IEnumerable<ValidationError> Validate(SaveMonthlyPlanCommand command)
    {
        if (!BudgetMonth.TryParse(command.Month, out _))
            yield return new ValidationError(nameof(command.Month), "Month must be YYYY-MM.");

        var scope = command.Scope?.Trim().ToLowerInvariant();
        if (scope is not ("shared" or "personal"))
            yield return new ValidationError(nameof(command.Scope), "Scope must be shared or personal.");
        if (scope == "shared" && command.ToSharedCosts is not null)
            yield return new ValidationError(nameof(command.ToSharedCosts), "Only a person's own plan sets money aside for shared costs.");
        if (scope == "personal" && command.ExpectedContributions is not null)
            yield return new ValidationError(nameof(command.ExpectedContributions), "Only the shared plan has expected contributions.");

        if (command.ExpectedRevision is < 1)
            yield return new ValidationError(nameof(command.ExpectedRevision), "The expected revision must be at least 1.");

        if (!IsAmountOrNothing(command.ExpectedIncome))
            yield return new ValidationError(nameof(command.ExpectedIncome), AmountMessage);
        if (!IsAmountOrNothing(command.ExpectedContributions))
            yield return new ValidationError(nameof(command.ExpectedContributions), AmountMessage);
        if (!IsAmountOrNothing(command.ToSharedCosts))
            yield return new ValidationError(nameof(command.ToSharedCosts), AmountMessage);

        foreach (var error in ValidateCategories(command))
            yield return error;
    }

    private static bool IsAmountOrNothing(string? text) => text is null || Money.TryParseNonNegative(text, out _);

    private static IEnumerable<ValidationError> ValidateCategories(SaveMonthlyPlanCommand command)
    {
        if (command.Categories is null)
        {
            yield return new ValidationError(nameof(command.Categories), "Send the planned categories; an empty list plans none.");
            yield break;
        }

        HashSet<ExpenseCategoryCode> seen = [];
        for (var i = 0; i < command.Categories.Count; i++)
        {
            var line = command.Categories[i];
            if (!ExpenseCategoryCode.TryParse(line?.Category, out var code))
                yield return new ValidationError($"{nameof(command.Categories)}[{i}].Category", "Unknown category.");
            else if (!seen.Add(code))
                yield return new ValidationError($"{nameof(command.Categories)}[{i}].Category", "Each category can be planned once.");

            if (!Money.TryParseNonNegative(line?.Amount, out _))
                yield return new ValidationError($"{nameof(command.Categories)}[{i}].Amount", AmountMessage);
        }
    }
}
