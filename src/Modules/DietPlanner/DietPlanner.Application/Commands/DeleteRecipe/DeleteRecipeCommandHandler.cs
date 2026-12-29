namespace DietPlanner.Application.Commands.DeleteRecipe;

using System.Globalization;
using DietPlanner.Application.Households;
using DietPlanner.Application.Persistence;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class DeleteRecipeCommandHandler(
    IRecipeRepository repository,
    HouseholdRosterProvider households,
    IDietPlannerReadDbContext db,
    IUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<DeleteRecipeCommand>
{
    public async Task HandleAsync(DeleteRecipeCommand command, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var recipe = await repository.GetByIdAsync(RecipeId.From(command.Id), ct)
            ?? throw new NotFoundException("Recipe", command.Id);

        // Without a household there is no person id. The empty one matches no meal, and the library rules go by auth subject.
        Guid callerId = command.PersonId ?? Guid.Empty;
        HouseholdRoster roster = await households.GetAsync(callerId, command.UserId, ct);
        roster.LibraryAccessFor(command.UserId).DemandEdit(recipe.CreatedByUserId, recipe.Visibility, "Recipe", command.Id);

        // Past meals do not block: the diary, nutrition and shopping queries still resolve a
        // soft-deleted recipe. For the same reason only meals of the caller's current household block:
        // nobody in it can change any other meal. "Today" is the UTC date, as the server does not know the
        // caller's zone.
        // ponytail: check-then-delete, a meal planned in between slips through; lock if it matters.
        var today = DateOnly.FromDateTime(now);
        Guid[] people = [callerId, .. roster.Members.Select(m => m.PersonId)];
        var planned = await db.MealEntries.AsNoTracking()
            .Where(e => people.Contains(e.PersonId)
                && (e.RecipeId == recipe.Id || e.ActualRecipeId == recipe.Id)
                && e.Date >= today)
            .Select(e => e.Date)
            .Distinct()
            .OrderBy(date => date)
            .ToListAsync(ct);
        if (planned.Count > 0)
        {
            string[] dates = [.. planned.Select(date => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture))];
            throw InUse.Refusal("This recipe is planned for today or later and cannot be deleted", "dates", dates, hidden: 0);
        }

        recipe.SoftDelete(now);
        repository.Update(recipe);
        await unitOfWork.CommitAsync(ct);
    }
}
