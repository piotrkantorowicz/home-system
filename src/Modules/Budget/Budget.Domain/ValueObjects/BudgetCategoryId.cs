namespace Budget.Domain.ValueObjects;

/// <summary>Typed identifier of a <c>BudgetCategory</c> aggregate; equality is by value.</summary>
/// <param name="Value">The underlying database key.</param>
public sealed record BudgetCategoryId(Guid Value)
{
    /// <summary>Generates a new identifier for a category row being stored.</summary>
    public static BudgetCategoryId New() => new(Guid.CreateVersion7());

    /// <summary>Wraps an existing key read from storage.</summary>
    /// <param name="value">The raw key.</param>
    public static BudgetCategoryId From(Guid value) => new(value);

    /// <inheritdoc />
    public override string ToString() => Value.ToString();
}
