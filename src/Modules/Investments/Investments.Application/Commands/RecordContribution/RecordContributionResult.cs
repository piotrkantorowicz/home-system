namespace Investments.Application.Commands.RecordContribution;

using Investments.Application.Queries.ListContributions;

/// <summary>Outcome of a record (or its replay).</summary>
/// <param name="Contribution">The entry as it was saved.</param>
/// <param name="Created"><see langword="true"/> when this call created it; <see langword="false"/> for a recognised retry.</param>
public sealed record RecordContributionResult(ContributionDto Contribution, bool Created);
