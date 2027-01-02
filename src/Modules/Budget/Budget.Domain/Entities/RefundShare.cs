namespace Budget.Domain.Entities;

using Budget.Domain.ValueObjects;

/// <summary>How much of a refund one participant of the expense gets back in settling up.</summary>
public sealed class RefundShare
{
    private RefundShare() { }

    internal RefundShare(RefundId refundId, ExpenseShare share, long minorUnits)
    {
        RefundId = refundId;
        PersonId = share.PersonId;
        PersonDisplayName = share.PersonDisplayName;
        Amount = Money.FromMinorUnits(minorUnits).Amount;
    }

    /// <summary>The owning refund.</summary>
    public RefundId RefundId { get; private set; } = default!;

    /// <summary>The participant.</summary>
    public Guid PersonId { get; private set; }

    /// <summary>Name snapshot taken from the expense.</summary>
    public string PersonDisplayName { get; private set; } = default!;

    /// <summary>Returned share, two decimals; can be zero.</summary>
    public decimal Amount { get; private set; }
}
