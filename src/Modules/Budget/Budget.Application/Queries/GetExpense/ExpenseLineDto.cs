namespace Budget.Application.Queries.GetExpense;

/// <summary>The part of an expense in one category.</summary>
/// <param name="Category">Category code.</param>
/// <param name="Amount">Decimal string with two fractional digits.</param>
public sealed record ExpenseLineDto(string Category, string Amount);
