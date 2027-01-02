namespace Budget.Application.Commands.CreateExpense;

using System.Diagnostics.CodeAnalysis;
using Budget.Application.Common;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class CreateExpenseCommandValidator : ICommandValidator<CreateExpenseCommand>
{
    public IEnumerable<ValidationError> Validate(CreateExpenseCommand command)
    {
        if (command.ClientRequestId == Guid.Empty)
            yield return new ValidationError(nameof(command.ClientRequestId), "A client request ID is required.");

        if (command.AccountId == Guid.Empty)
            yield return new ValidationError(nameof(command.AccountId), "An envelope is required.");

        if (!Money.TryParsePositive(command.Amount, out _))
            yield return new ValidationError(nameof(command.Amount), "Amount must be a positive number with at most two decimals, up to 9999999999.99.");

        foreach (var error in CategoryInput.Validate(command.Category, command.Lines))
            yield return error;

        if (command.FundingSource is not null && !TryParseFunding(command.FundingSource, out _))
            yield return new ValidationError(nameof(command.FundingSource), "Funding source must be Individual or HouseholdFunds.");

        if (command.ParticipantIds is { } ids && ids.Distinct().Count() != ids.Count)
            yield return new ValidationError(nameof(command.ParticipantIds), "A participant can only be listed once.");

        if (!ValidDescription(command.Description))
            yield return new ValidationError(nameof(command.Description), $"A description can be at most {Expense.MaxDescriptionLength} characters.");

        if (!ValidMerchant(command.Merchant))
            yield return new ValidationError(nameof(command.Merchant), MerchantMessage);
    }

    internal const string MerchantMessage = "A merchant can be at most 80 characters, without control characters.";

    internal static bool ValidMerchant(string? merchant) => Merchant.TryNormalize(merchant, out _);

    internal static bool ValidDescription(string? description)
        => Expense.TryNormalizeDescription(description, out _);

    /// <summary>Checks the form of a code only; the handler checks that the budget has the category.</summary>
    internal static bool TryParseCategory(string? value, [NotNullWhen(true)] out ExpenseCategoryCode? category)
        => ExpenseCategoryCode.TryParse(value, out category);

    internal static bool TryParseFunding(string? value, out FundingSource funding)
        => TryParseEnum(value, out funding);

    private static bool TryParseEnum<T>(string? value, out T result) where T : struct, Enum
    {
        result = default;
        return value?.Trim() is { } trimmed
               && Enum.TryParse(trimmed, ignoreCase: true, out result)
               && Enum.IsDefined(result)
               && trimmed.All(char.IsLetter); // rejects numeric enum values such as "1"
    }
}
