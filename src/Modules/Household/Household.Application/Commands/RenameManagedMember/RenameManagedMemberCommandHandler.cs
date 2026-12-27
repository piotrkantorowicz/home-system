namespace Household.Application.Commands.RenameManagedMember;

using Household.Application.Common;
using Household.Domain.Abstractions;
using Household.Domain.Exceptions;
using Household.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class RenameManagedMemberCommandHandler(
    HouseholdAccessService access,
    IPersonRepository persons,
    IHouseholdUnitOfWork unitOfWork,
    TimeProvider clock)
    : ICommandHandler<RenameManagedMemberCommand>
{
    public async Task HandleAsync(RenameManagedMemberCommand command, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var (_, household) = await access.RequireOwnerOrAdultAsync(
            command.RequestingAuthSubject, command.HouseholdId, ct);
        var targetId = PersonId.From(command.PersonId);

        // Checked before the person is loaded: an id from another household must not reach their record.
        if (!household.HasMember(targetId))
            throw new HouseholdDomainException("That person is not a member of this household.") { Code = HouseholdErrorCodes.MemberNotFound };

        var person = await persons.GetByIdAsync(targetId, ct)
            ?? throw new NotFoundException("Person", command.PersonId);

        person.Rename(command.DisplayName, now);
        await unitOfWork.CommitAsync(ct);
    }
}
