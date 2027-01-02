namespace Budget.Application.Queries.GetSummary;

/// <summary>Spending and income for one month and scope, with exact server totals.</summary>
/// <param name="Month"><c>YYYY-MM</c>; spending falls in the month of its purchase date.</param>
/// <param name="Scope"><c>Shared</c> (household envelopes) or <c>Personal</c> (one person's envelopes).</param>
/// <param name="Currency">The budget's currency.</param>
/// <param name="TotalGross">Expenses of the month.</param>
/// <param name="TotalRefunded">Refunds received in the month, also of older expenses.</param>
/// <param name="TotalSpent">Gross minus refunded, two decimals; can be below zero.</param>
/// <param name="ExpenseCount">Active expenses in the month across every envelope in scope; voided ones are excluded.</param>
/// <param name="Income">Income received in the month in this scope, decimal string; voided income is excluded.</param>
/// <param name="Difference">Income minus spending; negative when more was spent.</param>
/// <param name="Envelopes">One row per envelope in scope.</param>
/// <param name="Categories">Spending by category across the scope, largest first.</param>
public sealed record SummaryDto(
    string Month,
    string Scope,
    string Currency,
    string TotalGross,
    string TotalRefunded,
    string TotalSpent,
    int ExpenseCount,
    string Income,
    string Difference,
    IReadOnlyList<SummaryEnvelopeDto> Envelopes,
    IReadOnlyList<SummaryCategoryDto> Categories);
