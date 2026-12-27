namespace Household.Application.Commands.DeclineProfileTakeover;

using Household.Application.Common;
using Household.Domain.Abstractions;
using Household.Domain.Exceptions;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class DeclineProfileTakeoverCommandHandler(
    HouseholdAccessService access,
    IPersonRepository persons,
    IHouseholdUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<DeclineProfileTakeoverCommand>
{
    public async Task HandleAsync(DeclineProfileTakeoverCommand command, CancellationToken ct = default)
    {
        await persons.LockAuthSubjectAsync(command.RequestingAuthSubject, ct);
        var caller = await access.RequirePersonAsync(command.RequestingAuthSubject, ct);

        var profile = (await persons.GetTakeoverRequestsAsync(caller.Id, ct))
            .SingleOrDefault(p => p.Id.Value == command.PersonId)
            ?? throw new NotFoundException("Takeover request", command.PersonId) { Code = HouseholdErrorCodes.TakeoverRequestNotFound };

        // The address goes too. If it stayed, the next new login with it would get the profile without being asked.
        profile.CancelPendingAccountLink(clock.GetUtcNow().UtcDateTime);
        await unitOfWork.CommitAsync(ct);
    }
}
