namespace DietPlanner.Application.Commands.UpdateMealSchedule;

using System.Globalization;
using DietPlanner.Application.Households;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Exceptions;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateMealScheduleCommandHandler(
    IMealScheduleConfigRepository repository,
    IMealEntryRepository mealEntryRepository,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    HouseholdRosterProvider households) : ICommandHandler<UpdateMealScheduleCommand>
{
    public async Task HandleAsync(UpdateMealScheduleCommand command, CancellationToken ct = default)
    {
        var personId = command.ForPersonId ?? command.PersonId;
        HouseholdRoster roster = await households.GetAsync(command.PersonId, command.AuthSubject, ct);
        if (!roster.CanLogFor(personId))
            throw new ForbiddenException("You can only change your own meal schedule or one of a managed member.");

        var now = clock.GetUtcNow().UtcDateTime;
        MealScheduleConfig? config = await repository.GetByPersonIdAsync(personId, ct);

        if (config is null)
        {
            // First-time creation — all inputs must be brand new (no ids yet).
            var newSlots = command.Slots
                .Select(s => (s.Name, TimeOnly.Parse(s.DefaultTime, CultureInfo.InvariantCulture)))
                .ToList();

            config = MealScheduleConfig.Create(MealScheduleConfigId.New(), personId, newSlots, now);
            await repository.AddAsync(config, ct);
        }
        else
        {
            var upserts = command.Slots
                .Select(s => new MealSlotUpsert(
                    s.Id is null ? null : MealSlotId.From(s.Id.Value),
                    s.Name,
                    TimeOnly.Parse(s.DefaultTime, CultureInfo.InvariantCulture)))
                .ToList();

            // Block deletion of slots that have entries, naming all of them so a client can keep exactly those.
            List<string> inUse = [];
            foreach (MealSlotId slotId in config.ComputeRemovedSlots(upserts))
            {
                if (await mealEntryRepository.AnyForSlotAsync(slotId, ct))
                    inUse.Add(slotId.Value.ToString());
            }

            if (inUse.Count > 0)
            {
                throw new DietPlannerDomainException(
                    "Cannot delete a meal slot that has logged entries. Remove or reassign the entries first.",
                    new Dictionary<string, string[]> { ["Slots"] = [.. inUse] })
                {
                    Code = DietPlannerErrorCodes.MealSlotInUse,
                };
            }

            config.ApplyUpdate(upserts, now);
            repository.Update(config);
        }

        await unitOfWork.CommitAsync(ct);
    }
}
