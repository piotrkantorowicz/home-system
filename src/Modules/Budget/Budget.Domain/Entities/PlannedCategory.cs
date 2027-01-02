namespace Budget.Domain.Entities;

using Budget.Domain.ValueObjects;

/// <summary>The amount a monthly plan gives to one category.</summary>
public sealed class PlannedCategory
{
    private PlannedCategory() { }

    internal PlannedCategory(MonthlyPlanId planId, ExpenseCategoryCode category, Money amount)
    {
        PlanId = planId;
        Category = category;
        Amount = amount.Amount;
    }

    internal void Change(Money amount) => Amount = amount.Amount;

    /// <summary>The owning plan.</summary>
    public MonthlyPlanId PlanId { get; private set; } = default!;

    /// <summary>The category.</summary>
    public ExpenseCategoryCode Category { get; private set; } = default!;

    /// <summary>The planned amount, two decimals; may be zero.</summary>
    public decimal Amount { get; private set; }
}
