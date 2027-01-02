namespace Budget.Application.Common;

using Budget.Domain.Entities;
using Budget.Domain.ValueObjects;

/// <summary>A refund with the envelope that it lowers the spending of.</summary>
internal sealed class CountedRefund
{
    /// <summary>The refund.</summary>
    public required Refund Refund { get; init; }

    /// <summary>The envelope of its expense.</summary>
    public required BudgetAccountId AccountId { get; init; }
}
