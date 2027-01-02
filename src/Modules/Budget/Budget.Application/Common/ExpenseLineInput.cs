namespace Budget.Application.Common;

/// <summary>One category line of a split expense, as a client sends it.</summary>
/// <param name="Category">Category code; each line has a different one.</param>
/// <param name="Amount">Positive decimal string with at most two decimals, e.g. <c>"12.30"</c>. All lines add up to the expense's amount.</param>
public sealed record ExpenseLineInput(string Category, string Amount);
