namespace Budget.Domain.ValueObjects;

/// <summary>
/// Everything a person types into a monthly plan. A missing amount means "not planned"; zero means "nothing planned".
/// </summary>
/// <param name="ExpectedIncome">Income expected in the plan's scope.</param>
/// <param name="ExpectedContributions">Shared plan only: what the adults are expected to pay in, as one sum.</param>
/// <param name="ToSharedCosts">A person's own plan only: what they set aside for shared costs.</param>
/// <param name="Categories">The planned amount of each planned category.</param>
public sealed record PlannedAmounts(
    Money? ExpectedIncome,
    Money? ExpectedContributions,
    Money? ToSharedCosts,
    IReadOnlyDictionary<ExpenseCategoryCode, Money> Categories)
{
    /// <summary>Whether nothing at all is planned.</summary>
    public bool IsEmpty => ExpectedIncome is null && ExpectedContributions is null && ToSharedCosts is null && Categories.Count == 0;
}
