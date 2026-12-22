namespace DietPlanner.Application.Commands;

using Shared.Abstractions.Cqrs;

/// <summary>The accepted range of a plan start date, so a mistyped year cannot produce absurd week numbers.</summary>
internal static class PlanStartDateRule
{
    private static readonly DateOnly Earliest = new(2000, 1, 1);

    internal static IEnumerable<ValidationError> Validate(DateOnly? date, TimeProvider clock)
    {
        // A year ahead, plus a day for callers whose local date is ahead of UTC.
        var latest = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime).AddYears(1).AddDays(1);
        if (date is { } value && (value < Earliest || value > latest))
            yield return new ValidationError("PlanStartDate", $"PlanStartDate must be between {Earliest:yyyy-MM-dd} and {latest:yyyy-MM-dd}.");
    }
}
