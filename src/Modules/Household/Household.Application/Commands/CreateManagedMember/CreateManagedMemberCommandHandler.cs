namespace Household.Application.Commands.CreateManagedMember;

using Household.Application.Common;
using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.Exceptions;
using Household.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class CreateManagedMemberCommandHandler(
    HouseholdAccessService access,
    IPersonRepository persons,
    IHouseholdUnitOfWork unitOfWork,
    TimeProvider clock)
    : ICommandHandler<CreateManagedMemberCommand, Guid>
{
    public async Task<Guid> HandleAsync(CreateManagedMemberCommand command, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var (caller, household) = await access.RequireOwnerOrAdultAsync(
            command.RequestingAuthSubject, command.HouseholdId, ct);

        // An email prepares linking the member to an account, which is the owner's decision.
        if (!string.IsNullOrWhiteSpace(command.Email) && household.RoleOf(caller.Id) != HouseholdRole.Owner)
            throw new ForbiddenException("Only an owner can set an email for a managed member.");

        var personId = PersonId.New();
        var email = PersonEmail.CreateOrNull(command.Email);
        if (email is not null && (await persons.GetOthersByEmailAsync(email, personId, ct)).Count > 0)
            throw new HouseholdDomainException("Somebody else already uses this email address.") { Code = HouseholdErrorCodes.EmailInUse };

        var person = Person.CreateManaged(personId, command.DisplayName, email, now);

        await persons.AddAsync(person, ct);
        household.AddMember(person.Id, command.Role, now, command.Nickname);
        await unitOfWork.CommitAsync(ct);

        return person.Id.Value;
    }
}
