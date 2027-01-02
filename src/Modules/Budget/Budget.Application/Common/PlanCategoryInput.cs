namespace Budget.Application.Common;

/// <summary>A planned amount as sent.</summary>
/// <param name="Category">Category code.</param>
/// <param name="Amount">Decimal string, at most two decimals; zero means "nothing planned".</param>
public sealed record PlanCategoryInput(string Category, string Amount);
