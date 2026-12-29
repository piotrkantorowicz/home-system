namespace DietPlanner.Application.Commands.RecordSnack;

using DietPlanner.Application.Commands.OverrideMealEntry;
using DietPlanner.Application.Households;
using DietPlanner.Application.Nutrition;
using DietPlanner.Application.OperationReceipts;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class RecordSnackCommandHandler(
    IMealEntryRepository repository,
    IMealScheduleConfigRepository scheduleRepository,
    IProductRepository productRepository,
    IMealNutritionService nutrition,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    HouseholdRosterProvider households,
    OperationReplay replay) : ICommandHandler<RecordSnackCommand, Guid>
{
    private const string Operation = "record_snack";

    public async Task<Guid> HandleAsync(RecordSnackCommand command, CancellationToken ct = default)
    {
        var personId = command.ForPersonId ?? command.PersonId;
        HouseholdRoster roster = await households.GetAsync(command.PersonId, command.AuthSubject, ct);
        if (!roster.CanLogFor(personId))
            throw new ForbiddenException("You can only record snacks for yourself or a managed member.");

        var slotId = MealSlotId.From(command.MealSlotId);
        var schedule = await scheduleRepository.GetByPersonIdAsync(personId, ct)
            ?? throw new NotFoundException("MealScheduleConfig", personId);
        if (schedule.Slots.All(s => s.Id != slotId))
            throw new NotFoundException("MealSlot", command.MealSlotId);

        LibraryAccess library = await households.GetLibraryAccessAsync(command.AuthSubject, ct);
        var products = await EatenProductReader.ReadAsync(productRepository, library, command.Products, [], ct);

        var now = clock.GetUtcNow().UtcDateTime;
        var id = MealEntryId.New();
        if (command.OperationKey is { } key)
        {
            // The fields that define "the same snack"; the key and caller are scoped by the receipt itself.
            var canonical = new
            {
                PersonId = personId,
                command.Date,
                command.MealSlotId,
                command.Products,
                command.Notes,
                command.MealTime,
            };
            if (await replay.ClaimOrReplayAsync(command.AuthSubject, Operation, key, canonical, id.Value, now, ct) is { } original)
                return original;
        }

        var snack = MealEntry.RecordSnack(id, personId, command.Date, slotId, products,
            command.Notes, command.MealTime, now);
        await nutrition.KeepEatenFiguresAsync([snack], ct);
        await repository.AddAsync(snack, ct);
        await unitOfWork.CommitAsync(ct);
        return id.Value;
    }
}
