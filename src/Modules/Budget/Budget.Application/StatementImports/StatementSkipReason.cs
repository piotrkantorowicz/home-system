namespace Budget.Application.StatementImports;

/// <summary>Why a parsed statement row is not an expense candidate (<c>bank-import.md</c> §3).</summary>
internal enum StatementSkipReason
{
    /// <summary>Pending or blocked funds; only booked rows become expenses.</summary>
    NotBooked,

    /// <summary>Money coming in, which is not an expense.</summary>
    Incoming,

    /// <summary>Money moved between the user's own accounts or to a card; counting it would double-count spending.</summary>
    OwnTransfer,
}
