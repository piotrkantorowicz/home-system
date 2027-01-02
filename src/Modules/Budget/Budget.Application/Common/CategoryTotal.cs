namespace Budget.Application.Common;

using Budget.Domain.ValueObjects;

/// <summary>Spending in one category.</summary>
/// <param name="Category">The category.</param>
/// <param name="Gross">Expenses.</param>
/// <param name="Refunded">Refunds, also of older expenses.</param>
internal sealed record CategoryTotal(ExpenseCategoryCode Category, decimal Gross, decimal Refunded)
{
    /// <summary>Gross minus refunded; can be below zero.</summary>
    public decimal Spent => Gross - Refunded;
}
