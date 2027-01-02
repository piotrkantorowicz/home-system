namespace Budget.Application.Common;

using Budget.Application.Commands.CreateExpense;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>Shape checks and parsing that the commands for recurring expenses share.</summary>
internal static class RecurringShape
{
    /// <summary>Checks the values that each entry proposes.</summary>
    /// <param name="terms">Raw input.</param>
    public static IEnumerable<ValidationError> Validate(RecurringTermsInput terms)
    {
        if (terms.AccountId == Guid.Empty)
            yield return new ValidationError(nameof(terms.AccountId), "An envelope is required.");
        if (!Money.TryParsePositive(terms.Amount, out _))
            yield return new ValidationError(nameof(terms.Amount), AmountMessage);
        if (!ExpenseCategoryCode.TryParse(terms.Category, out _))
            yield return new ValidationError(nameof(terms.Category), "Unknown category.");

        foreach (var error in ValidateOptional(terms.FundingSource, terms.ParticipantIds, terms.Description, terms.Merchant))
            yield return error;
    }

    /// <summary>Checks the values that can be left out.</summary>
    /// <param name="fundingSource">Raw funding source.</param>
    /// <param name="participantIds">Raw participants.</param>
    /// <param name="description">Raw note.</param>
    /// <param name="merchant">Raw merchant.</param>
    public static IEnumerable<ValidationError> ValidateOptional(
        string? fundingSource, IReadOnlyList<Guid>? participantIds, string? description, string? merchant)
    {
        if (fundingSource is not null && !CreateExpenseCommandValidator.TryParseFunding(fundingSource, out _))
            yield return new ValidationError("FundingSource", "Funding source must be Individual or HouseholdFunds.");
        if (participantIds is { } ids && ids.Distinct().Count() != ids.Count)
            yield return new ValidationError("ParticipantIds", "A participant can only be listed once.");
        if (!CreateExpenseCommandValidator.ValidDescription(description))
            yield return new ValidationError("Description", $"A description can be at most {Expense.MaxDescriptionLength} characters.");
        if (!CreateExpenseCommandValidator.ValidMerchant(merchant))
            yield return new ValidationError("Merchant", CreateExpenseCommandValidator.MerchantMessage);
    }

    public const string AmountMessage = "Amount must be a positive number with at most two decimals, up to 9999999999.99.";

    /// <summary>Checks the revision of a change.</summary>
    /// <param name="expectedRevision">Raw input.</param>
    public static IEnumerable<ValidationError> ValidateRevision(int expectedRevision)
    {
        if (expectedRevision < 1)
            yield return new ValidationError("ExpectedRevision", "The expected revision is required.");
    }

    /// <summary>Parses an interval; numbers are refused.</summary>
    /// <param name="value">Raw input.</param>
    /// <param name="interval">The interval.</param>
    public static bool TryParseInterval(string? value, out RecurrenceInterval interval)
    {
        interval = default;
        return value?.Trim() is { } text && text.All(char.IsLetter) && Enum.TryParse(text, ignoreCase: true, out interval) && Enum.IsDefined(interval);
    }

    /// <summary>The terms of already checked input; the payer and participants must be eligible now.</summary>
    /// <param name="input">Checked input.</param>
    /// <param name="caller">The caller.</param>
    /// <param name="account">The envelope.</param>
    /// <exception cref="Domain.Exceptions.BudgetDomainException">The payer or a participant is not eligible.</exception>
    public static RecurringExpenseTerms Parse(RecurringTermsInput input, BudgetCaller caller, BudgetAccount account)
    {
        var funding = Funding(input.FundingSource);
        var (paidBy, participants) = ExpenseParties.Resolve(caller, account, funding, input.PaidByPersonId, input.ParticipantIds);
        return new RecurringExpenseTerms(
            AmountOf(input.Amount), CategoryOf(input.Category), funding, paidBy, participants, input.Description, input.Merchant);
    }

    /// <summary>The funding source of checked input; individual when left out.</summary>
    /// <param name="value">Checked input.</param>
    public static FundingSource Funding(string? value)
        => value is null ? FundingSource.Individual : Enum.Parse<FundingSource>(value.Trim(), ignoreCase: true);

    /// <summary>The amount of checked input.</summary>
    /// <param name="value">Checked input.</param>
    public static Money AmountOf(string value)
        => Money.TryParsePositive(value, out var amount) ? amount : throw new InvalidOperationException("Unvalidated amount.");

    /// <summary>The category of checked input.</summary>
    /// <param name="value">Checked input.</param>
    public static ExpenseCategoryCode CategoryOf(string value)
        => ExpenseCategoryCode.TryParse(value, out var code) ? code : throw new InvalidOperationException("Unvalidated category.");
}
