namespace Budget.Domain.ValueObjects;

/// <summary>What somebody decided about one date of a recurring expense. An undecided date has no row.</summary>
public enum RecurringEntryStatus
{
    /// <summary>It was recorded as an expense.</summary>
    Confirmed,

    /// <summary>It was left out.</summary>
    Skipped,
}
