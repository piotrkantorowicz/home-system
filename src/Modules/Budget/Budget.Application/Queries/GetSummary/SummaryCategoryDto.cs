namespace Budget.Application.Queries.GetSummary;

/// <summary>Spending in one category for the scope and month.</summary>
/// <param name="Category">Category code.</param>
/// <param name="Gross">Expenses of the month.</param>
/// <param name="Refunded">Refunds received in the month, also of older expenses.</param>
/// <param name="Spent">Gross minus refunded, two decimals; can be below zero.</param>
public sealed record SummaryCategoryDto(string Category, string Gross, string Refunded, string Spent);
