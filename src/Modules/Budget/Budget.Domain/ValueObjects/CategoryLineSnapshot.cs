namespace Budget.Domain.ValueObjects;

/// <summary>One category line inside a stored expense request or revision snapshot.</summary>
public sealed record CategoryLineSnapshot
{
    /// <summary>Category code.</summary>
    public required string CategoryCode { get; init; }

    /// <summary>Exact amount, two decimals.</summary>
    public required decimal Amount { get; init; }
}
