namespace Budget.Domain.Entities;

using Budget.Domain.ValueObjects;

/// <summary>
/// One category's part of a split expense. It belongs to one revision of the expense: when a version that does not
/// know lines corrects the expense, the revision moves on without them, and they no longer count.
/// </summary>
public sealed class ExpenseCategoryLine
{
    private ExpenseCategoryLine() { }

    internal ExpenseCategoryLine(ExpenseId expenseId, CategoryLine line, int revision)
    {
        ExpenseId = expenseId;
        Category = line.Category;
        Update(line.Amount, revision);
    }

    /// <summary>The owning expense.</summary>
    public ExpenseId ExpenseId { get; private set; } = default!;

    /// <summary>The category.</summary>
    public ExpenseCategoryCode Category { get; private set; } = default!;

    /// <summary>Exact amount, two decimals.</summary>
    public decimal Amount { get; private set; }

    /// <summary>The expense revision this line belongs to.</summary>
    public int Revision { get; private set; }

    internal void Update(Money amount, int revision)
    {
        Amount = amount.Amount;
        Revision = revision;
    }

    internal void CarryTo(int revision) => Revision = revision;
}
