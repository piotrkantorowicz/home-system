namespace Budget.Domain.ValueObjects;

/// <summary>What each entry of a recurring expense proposes.</summary>
/// <param name="Amount">Positive amount.</param>
/// <param name="Category">One category.</param>
/// <param name="Funding">Funding source.</param>
/// <param name="PaidBy">Whose money pays; <see langword="null"/> for household funds.</param>
/// <param name="Participants">Adults sharing the cost; empty for household funds and personal envelopes.</param>
/// <param name="Description">Optional short note.</param>
/// <param name="Merchant">Optional merchant as shown.</param>
public sealed record RecurringExpenseTerms(
    Money Amount,
    ExpenseCategoryCode Category,
    FundingSource Funding,
    PersonRef? PaidBy,
    IReadOnlyCollection<PersonRef> Participants,
    string? Description,
    string? Merchant);
