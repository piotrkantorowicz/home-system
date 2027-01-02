namespace Budget.Domain.ValueObjects;

/// <summary>Typed identifier of a <c>MonthlyPlan</c> aggregate; equality is by value.</summary>
/// <param name="Value">The underlying database key.</param>
public sealed record MonthlyPlanId(Guid Value)
{
    /// <summary>Generates a new identifier for a plan being saved for the first time.</summary>
    public static MonthlyPlanId New() => new(Guid.CreateVersion7());

    /// <summary>Wraps an existing key read from storage.</summary>
    /// <param name="value">The raw key.</param>
    public static MonthlyPlanId From(Guid value) => new(value);

    /// <inheritdoc />
    public override string ToString() => Value.ToString();
}
