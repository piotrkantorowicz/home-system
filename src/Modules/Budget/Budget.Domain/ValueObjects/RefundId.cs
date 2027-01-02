namespace Budget.Domain.ValueObjects;

/// <summary>Strongly typed identifier of a refund.</summary>
/// <param name="Value">Raw value.</param>
public sealed record RefundId(Guid Value)
{
    /// <summary>A new, time-ordered identifier.</summary>
    public static RefundId New() => new(Guid.CreateVersion7());

    /// <summary>Wraps a stored value.</summary>
    /// <param name="value">Raw value.</param>
    public static RefundId From(Guid value) => new(value);

    /// <inheritdoc />
    public override string ToString() => Value.ToString();
}
