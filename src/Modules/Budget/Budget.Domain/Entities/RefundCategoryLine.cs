namespace Budget.Domain.Entities;

using Budget.Domain.ValueObjects;

/// <summary>How much of a refund belongs to one category. Every refund has at least one line.</summary>
public sealed class RefundCategoryLine
{
    private RefundCategoryLine() { }

    internal RefundCategoryLine(RefundId refundId, CategoryLine line)
    {
        RefundId = refundId;
        Category = line.Category;
        Amount = line.Amount.Amount;
    }

    /// <summary>The owning refund.</summary>
    public RefundId RefundId { get; private set; } = default!;

    /// <summary>A category of the expense.</summary>
    public ExpenseCategoryCode Category { get; private set; } = default!;

    /// <summary>Positive amount, two decimals.</summary>
    public decimal Amount { get; private set; }
}
