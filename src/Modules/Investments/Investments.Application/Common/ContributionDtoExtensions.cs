namespace Investments.Application.Common;

using Investments.Application.Queries.ListContributions;
using Investments.Domain.Aggregates;

internal static class ContributionDtoExtensions
{
    /// <summary>Maps an entry loaded or written by a command.</summary>
    public static ContributionDto ToDto(this Contribution contribution, string recordedByName)
        => new(
            contribution.Id.Value, contribution.Date, contribution.Direction.ToString(),
            WalletReadExtensions.Format(contribution.Amount),
            contribution.Note, recordedByName, contribution.RecordedAt, contribution.Version);
}
