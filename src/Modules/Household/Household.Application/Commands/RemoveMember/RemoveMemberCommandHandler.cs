namespace Household.Application.Commands.RemoveMember;

using Household.Application.Common;
using Household.Domain.Abstractions;
using Household.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class RemoveMemberCommandHandler(
    HouseholdAccessService access,
    IPersonRepository persons,
    IHouseholdUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<RemoveMemberCommand>
{
    public async Task HandleAsync(RemoveMemberCommand command, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var (_, household) = await access.RequireOwnerAsync(
            command.RequestingAuthSubject, command.HouseholdId, ct);

        var personId = PersonId.From(command.PersonId);
        household.RemoveMember(personId, now);
        (await persons.GetByIdAsync(personId, ct))?.CancelPendingAccountLink(now);
        await unitOfWork.CommitAsync(ct);
    }
}
