namespace Budget.Domain.ValueObjects;

/// <summary>The part of an expense that belongs to one category.</summary>
/// <param name="Category">The category.</param>
/// <param name="Amount">Its part of the expense's amount.</param>
public sealed record CategoryLine(ExpenseCategoryCode Category, Money Amount);
