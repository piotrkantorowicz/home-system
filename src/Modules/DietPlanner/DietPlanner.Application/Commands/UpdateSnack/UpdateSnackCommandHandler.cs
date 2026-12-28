namespace DietPlanner.Application.Commands.UpdateSnack;

using DietPlanner.Application.Commands.OverrideMealEntry;
using DietPlanner.Application.Households;
using DietPlanner.Application.Nutrition;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class UpdateSnackCommandHandler(
    IMealEntryRepository repository,
    IMealScheduleConfigRepository scheduleRepository,
    IProductRepository productRepository,
    IMealNutritionService nutrition,
    IUnitOfWork unitOfWork,
    TimeProvider clock,
    HouseholdRosterProvider households) : ICommandHandler<UpdateSnackCommand>
{
    public async Task HandleAsync(UpdateSnackCommand command, CancellationToken ct = default)
    {
        var snack = await repository.GetByIdAsync(MealEntryId.From(command.Id), ct)
            ?? throw new NotFoundException("MealEntry", command.Id);

        HouseholdRoster roster = await households.GetAsync(command.PersonId, command.AuthSubject, ct);
        roster.Demand(snack.PersonId, roster.CanLogFor(snack.PersonId), "MealEntry", command.Id);

        var slotId = MealSlotId.From(command.MealSlotId);
        var schedule = await scheduleRepository.GetByPersonIdAsync(snack.PersonId, ct)
            ?? throw new NotFoundException("MealScheduleConfig", snack.PersonId);
        if (schedule.Slots.All(s => s.Id != slotId))
            throw new NotFoundException("MealSlot", command.MealSlotId);

        LibraryAccess library = await households.GetLibraryAccessAsync(command.AuthSubject, ct);
        var products = await EatenProductReader.ReadAsync(
            productRepository, library, command.Products, snack.ActualProducts, ct);

        snack.UpdateSnack(command.Date, slotId, products, command.Notes, command.MealTime, clock.GetUtcNow().UtcDateTime);
        await nutrition.KeepEatenFiguresAsync([snack], ct);
        repository.Update(snack);
        await unitOfWork.CommitAsync(ct);
    }
}
