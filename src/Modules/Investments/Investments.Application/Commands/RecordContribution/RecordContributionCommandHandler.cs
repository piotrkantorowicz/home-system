namespace Investments.Application.Commands.RecordContribution;

using Investments.Application.Common;
using Investments.Application.Queries.ListContributions;
using Investments.Domain.Abstractions;
using Investments.Domain.Aggregates;
using Investments.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class RecordContributionCommandHandler(
    InvestmentsAccessService access,
    IWalletRepository wallets,
    IContributionRepository contributions,
    IInvestmentsUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<RecordContributionCommand, RecordContributionResult>
{
    public async Task<RecordContributionResult> HandleAsync(RecordContributionCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var wallet = await wallets.LoadAccessibleAsync(caller, command.WalletId, ct);
        if (!Money.TryParse(command.Amount, out var amount))
            throw new InvalidOperationException("Amount is checked by RecordContributionCommandValidator.");
        var direction = EnumValue.Parse<ContributionDirection>(command.Direction);

        // Authorised above; now recognise a retry before the archive and date rules, which may have changed the answer since.
        await contributions.LockRequestAsync(wallet.HouseholdId, caller.PersonId, command.ClientRequestId, ct);
        var previous = await contributions.FindByRequestAsync(wallet.HouseholdId, caller.PersonId, command.ClientRequestId, ct);
        if (previous is not null)
        {
            return previous.MatchesRequest(wallet.Id, command.Date, direction, amount, command.Note)
                ? new RecordContributionResult(ToDto(previous), Created: false)
                : throw new ConflictException("This request ID was already used for a different deposit or withdrawal.");
        }

        var name = caller.NameOf(caller.PersonId) ?? "Unknown";
        var contribution = Contribution.Record(
            ContributionId.New(), wallet, command.Date, direction, amount, command.Note,
            caller.PersonId, name, command.ClientRequestId, HouseholdCalendar.Today(clock), clock.GetUtcNow());
        await contributions.AddAsync(contribution, ct);
        await unitOfWork.CommitAsync(ct);

        return new RecordContributionResult(ToDto(contribution), Created: true);
    }

    private static ContributionDto ToDto(Contribution contribution)
        => new(
            contribution.Id.Value, contribution.Date, contribution.Direction.ToString(),
            WalletReadExtensions.Format(contribution.Amount),
            contribution.Note, contribution.RecordedByName, contribution.RecordedAt);
}
