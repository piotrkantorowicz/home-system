namespace Household.Application.Commands.AcceptProfileTakeover;

using Household.Application.Common;
using Household.Domain.Abstractions;
using Household.Domain.Exceptions;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class AcceptProfileTakeoverCommandHandler(
    HouseholdAccessService access,
    IPersonRepository persons,
    IHouseholdRepository households,
    IHouseholdUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<AcceptProfileTakeoverCommand>
{
    public async Task HandleAsync(AcceptProfileTakeoverCommand command, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        // Creating or joining a household takes the same lock, so the caller cannot get one in between.
        await persons.LockAuthSubjectAsync(command.RequestingAuthSubject, ct);
        var caller = await access.RequirePersonAsync(command.RequestingAuthSubject, ct);

        if (await households.GetByMemberPersonIdAsync(caller.Id, ct) is not null)
            throw new HouseholdDomainException("You already belong to a household.") { Code = HouseholdErrorCodes.AlreadyInHousehold };

        var requests = await persons.GetTakeoverRequestsAsync(caller.Id, ct);
        var profile = requests.SingleOrDefault(p => p.Id.Value == command.PersonId);
        if (profile is null || await households.GetByMemberPersonIdAsync(profile.Id, ct) is null)
            throw new NotFoundException("Takeover request", command.PersonId) { Code = HouseholdErrorCodes.TakeoverRequestNotFound };

        profile.TakeOverWith(caller, now);
        foreach (var other in requests.Where(p => p != profile))
            other.CancelPendingAccountLink(now);

        await unitOfWork.CommitAsync(ct);
    }
}
