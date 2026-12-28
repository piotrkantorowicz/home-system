namespace Investments.Application.Common;

using Investments.Domain.Aggregates;
using Investments.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>The input rules a new and a corrected deposit or withdrawal share.</summary>
internal static class ContributionFields
{
    public static IEnumerable<ValidationError> Validate(string direction, string amount, string? note)
    {
        if (!EnumValue.TryParse<ContributionDirection>(direction, out _))
            yield return new ValidationError("Direction", $"Direction must be one of: {EnumValue.Names<ContributionDirection>()}.");

        if (!Money.TryParse(amount, out var money) || money.MinorUnits == 0)
            yield return new ValidationError(
                "Amount", "Amount must be a decimal such as 500.00: greater than zero, at most two decimals, at most 9999999999.99.");

        if (note?.Trim().Length > Contribution.MaxNoteLength)
            yield return new ValidationError("Note", $"Note must be at most {Contribution.MaxNoteLength} characters.");
    }
}
