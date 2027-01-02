namespace Budget.Domain.ValueObjects;

/// <summary>How often a recurring expense falls due. The value is the number of months between two dates.</summary>
public enum RecurrenceInterval
{
    /// <summary>Every month.</summary>
    Month = 1,

    /// <summary>Every three months.</summary>
    Quarter = 3,

    /// <summary>Every twelve months.</summary>
    Year = 12,
}
