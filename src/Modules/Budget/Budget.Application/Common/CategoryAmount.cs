namespace Budget.Application.Common;

using Budget.Domain.ValueObjects;

/// <summary>What one expense spent in one category. A split expense gives one per line, so never count expenses with it.</summary>
internal sealed class CategoryAmount
{
    /// <summary>The envelope.</summary>
    public required BudgetAccountId AccountId { get; init; }

    /// <summary>The purchase date.</summary>
    public required DateOnly OccurredOn { get; init; }

    /// <summary>The category.</summary>
    public required ExpenseCategoryCode Category { get; init; }

    /// <summary>The part of the expense in that category.</summary>
    public required decimal Amount { get; init; }
}
