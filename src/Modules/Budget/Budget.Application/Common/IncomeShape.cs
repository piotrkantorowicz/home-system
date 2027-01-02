namespace Budget.Application.Common;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>Field checks shared by the income commands.</summary>
internal static class IncomeShape
{
    public static IEnumerable<ValidationError> ValidateValues(Guid clientRequestId, string? amount, DateOnly receivedOn, string? source, string? note)
    {
        if (clientRequestId == Guid.Empty)
            yield return new ValidationError("ClientRequestId", "A client request ID is required.");

        if (!Money.TryParsePositive(amount, out _))
            yield return new ValidationError("Amount", "Amount must be a positive number with at most two decimals, up to 9999999999.99.");

        if (receivedOn == default)
            yield return new ValidationError("ReceivedOn", "A date is required.");

        if (Income.Collapse(source) is not { Length: <= Income.MaxSourceLength } || HasNul(source))
            yield return new ValidationError("Source", $"Source must be 1–{Income.MaxSourceLength} characters, without NUL.");

        if (Income.Collapse(note) is { Length: > Income.MaxNoteLength } || HasNul(note))
            yield return new ValidationError("Note", $"A note can be at most {Income.MaxNoteLength} characters, without NUL.");
    }

    public static IEnumerable<ValidationError> ValidateChange(int expectedRevision, string? reason)
    {
        if (expectedRevision < 1)
            yield return new ValidationError("ExpectedRevision", "The expected revision is required.");

        if (reason?.Trim() is not { Length: > 0 and <= Income.MaxReasonLength } || HasNul(reason))
            yield return new ValidationError("Reason", $"A reason of 1–{Income.MaxReasonLength} characters, without NUL, is required.");
    }

    /// <summary>PostgreSQL cannot store this character in a text.</summary>
    private static bool HasNul(string? text) => text?.Contains('\0', StringComparison.Ordinal) == true;
}
