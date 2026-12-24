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

        LibraryAccess access = await households.GetLibraryAccessAsync(command.UserId, ct);
        access.DemandEdit(recipe.CreatedByUserId, recipe.Visibility, "Recipe", command.Id);

        // Past meals do not block: the diary, nutrition and shopping queries still resolve a
        // soft-deleted recipe. "Today" is the UTC date, as the server does not know the caller's zone.
        // ponytail: check-then-delete, a meal planned in between slips through; lock if it matters.
        var today = DateOnly.FromDateTime(now);
        var planned = await db.MealEntries.AsNoTracking()
            .Where(e => (e.RecipeId == recipe.Id || e.ActualRecipeId == recipe.Id) && e.Date >= today)
            .OrderBy(e => e.Date)
            .Select(e => new { e.PersonId, e.Date })
            .ToListAsync(ct);
        if (planned.Count > 0)
        {
            HouseholdRoster roster = await households.GetAsync(command.PersonId, command.UserId, ct);
            var own = planned.Where(e => roster.IsMember(e.PersonId)).ToList();
            string[] dates = [.. own.Select(e => e.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).Distinct()];
            // Counted in days, like the listed dates, so the two can be added up.
            int otherDays = planned.Select(e => e.Date).Distinct().Count() - dates.Length;
            throw InUse.Refusal("This recipe is planned for today or later and cannot be deleted", "dates", dates, otherDays);
        }

        recipe.SoftDelete(now);
        repository.Update(recipe);
        await unitOfWork.CommitAsync(ct);
    }
}
