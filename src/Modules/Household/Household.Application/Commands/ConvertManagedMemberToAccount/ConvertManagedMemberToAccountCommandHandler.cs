namespace Household.Application.Commands.ConvertManagedMemberToAccount;

using Household.Application.Common;
using Household.Domain.Abstractions;
using Household.Domain.Exceptions;
using Household.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class ConvertManagedMemberToAccountCommandHandler(
    HouseholdAccessService access,
    IPersonRepository persons,
    IHouseholdRepository households,
    IHouseholdUnitOfWork unitOfWork,
    TimeProvider clock)
    : ICommandHandler<ConvertManagedMemberToAccountCommand>
{
    public async Task HandleAsync(ConvertManagedMemberToAccountCommand command, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var (_, household) = await access.RequireOwnerAsync(
            command.RequestingAuthSubject, command.HouseholdId, ct);

        // Creating or joining a household takes the same lock, so the account cannot get one while it is being asked.
        var email = PersonEmail.Create(command.Email);
        foreach (var subject in await persons.GetAuthSubjectsByEmailAsync(email, ct))
            await persons.LockAuthSubjectAsync(subject, ct);

        var person = await persons.GetByIdAsync(PersonId.From(command.PersonId), ct)
            ?? throw new NotFoundException("Person", command.PersonId);

        // Asked again, after the person is loaded: the household above was read before the wait for the lock, and the
        // member may have been removed since. A removal saved later than this conflicts on the person.
        var current = await households.GetByMemberPersonIdAsync(person.Id, ct);
        if (current?.Id != household.Id)
            throw new HouseholdDomainException("That person is not a member of this household.") { Code = HouseholdErrorCodes.MemberNotFound };

        // One account with the address signed in too early: it is asked to accept. With two managed members or two
        // accounts on one address, only chance would decide who gets this profile.
        var others = await persons.GetOthersByEmailAsync(email, person.Id, ct);
        if (others.Count > 1 || others.Any(p => !p.IsLinked))
            throw new HouseholdDomainException("Somebody else already uses this email address.") { Code = HouseholdErrorCodes.EmailInUse };

        person.MarkPendingAccountLink(email, now, others.SingleOrDefault());

        await unitOfWork.CommitAsync(ct);
    }
}
