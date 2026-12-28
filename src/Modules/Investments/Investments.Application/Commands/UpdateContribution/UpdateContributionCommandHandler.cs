namespace Investments.Application.Commands.UpdateContribution;

using Investments.Application.Common;
using Investments.Application.Queries.ListContributions;
using Investments.Domain.Abstractions;
using Investments.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateContributionCommandHandler(
    InvestmentsAccessService access,
    IWalletRepository wallets,
    IContributionRepository contributions,
    IInvestmentsUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<UpdateContributionCommand, ContributionDto>
{
    public async Task<ContributionDto> HandleAsync(UpdateContributionCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var wallet = await wallets.LoadAccessibleAsync(caller, command.WalletId, ct);
        var contribution = await contributions.GetAsync(wallet.Id, ContributionId.From(command.ContributionId), ct)
            ?? throw new NotFoundException("Contribution", command.ContributionId);
        if (contribution.Version != command.Version)
            throw new ConflictException("This deposit or withdrawal was changed by someone else. Reload and try again.");
        if (!Money.TryParse(command.Amount, out var amount))
            throw new InvalidOperationException("Amount is checked by UpdateContributionCommandValidator.");

        contribution.Correct(
            command.Date, EnumValue.Parse<ContributionDirection>(command.Direction), amount, command.Note,
            HouseholdCalendar.Today(clock));
        await unitOfWork.CommitOrThrowConflictAsync(ct);

        return contribution.ToDto(caller.NameOf(contribution.RecordedByPersonId) ?? contribution.RecordedByName);
    }
}
