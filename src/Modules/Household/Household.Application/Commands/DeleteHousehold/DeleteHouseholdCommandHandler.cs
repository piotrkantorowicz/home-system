namespace Household.Application.Commands.DeleteHousehold;

using Household.Application.Common;
using Household.Domain.Abstractions;
using Shared.Abstractions.Cqrs;

internal sealed class DeleteHouseholdCommandHandler(
    HouseholdAccessService access,
    IHouseholdRepository households,
    IPersonRepository persons,
    IHouseholdUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<DeleteHouseholdCommand>
{
    public async Task HandleAsync(DeleteHouseholdCommand command, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var (_, household) = await access.RequireOwnerAsync(
            command.RequestingAuthSubject, command.HouseholdId, ct);

        var pending = await persons.GetPendingAccountLinksAsync([.. household.Members.Select(m => m.PersonId)], ct);
        foreach (var person in pending)
            person.CancelPendingAccountLink(now);

        households.Remove(household);
        await unitOfWork.CommitAsync(ct);
    }
}
