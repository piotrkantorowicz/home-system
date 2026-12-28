namespace DietPlanner.Application.Commands.DeleteMealEntry;

using DietPlanner.Application.Households;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class DeleteMealEntryCommandHandler(
    IMealEntryRepository repository,
    IUnitOfWork unitOfWork,
    HouseholdRosterProvider households) : ICommandHandler<DeleteMealEntryCommand>
{
    public async Task HandleAsync(DeleteMealEntryCommand command, CancellationToken ct = default)
    {
        var entry = await repository.GetByIdAsync(MealEntryId.From(command.Id), ct)
            ?? throw new NotFoundException("MealEntry", command.Id);

        HouseholdRoster roster = await households.GetAsync(command.PersonId, command.AuthSubject, ct);
        // The plan is shared; a snack is personal data, like recording or editing one.
        var allowed = entry.IsSnack ? roster.CanLogFor(entry.PersonId) : roster.CanPlanFor(entry.PersonId);
        roster.Demand(entry.PersonId, allowed, "MealEntry", command.Id);

        repository.Delete(entry);
        await unitOfWork.CommitAsync(ct);
    }
}
