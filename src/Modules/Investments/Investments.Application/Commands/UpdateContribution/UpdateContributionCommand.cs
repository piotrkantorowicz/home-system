namespace Investments.Application.Commands.UpdateContribution;

using Investments.Application.Queries.ListContributions;
using Shared.Abstractions.Cqrs;

/// <summary>Corrects one deposit or withdrawal. Allowed on archived wallets.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="WalletId">A wallet the caller may see.</param>
/// <param name="ContributionId">One of that wallet's contributions; not-found otherwise.</param>
/// <param name="Date">When the money moved; not in the future.</param>
/// <param name="Direction"><c>Deposit</c> or <c>Withdrawal</c>.</param>
/// <param name="Amount">Decimal string, &gt; 0, at most two decimals.</param>
/// <param name="Note"><see langword="null"/> keeps the saved note; an empty one clears it.</param>
/// <param name="Version">The concurrency token the caller last saw; a mismatch is a 409.</param>
public sealed record UpdateContributionCommand(
    string AuthSubject, Guid WalletId, Guid ContributionId, DateOnly Date, string Direction, string Amount, string? Note, uint Version)
    : ICommand<ContributionDto>;
