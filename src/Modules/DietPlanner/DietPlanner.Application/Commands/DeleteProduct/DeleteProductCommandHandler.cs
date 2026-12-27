namespace DietPlanner.Application.Commands.DeleteProduct;

using DietPlanner.Application.Households;
using DietPlanner.Application.Persistence;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class DeleteProductCommandHandler(
    IProductRepository repository,
    HouseholdRosterProvider households,
    IDietPlannerReadDbContext db,
    IUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<DeleteProductCommand>
{
    public async Task HandleAsync(DeleteProductCommand command, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var product = await repository.GetByIdAsync(ProductId.From(command.Id), ct)
            ?? throw new NotFoundException("Product", command.Id);

        LibraryAccess access = await households.GetLibraryAccessAsync(command.UserId, ct);
        access.DemandEdit(product.CreatedByUserId, product.Visibility, "Product", command.Id);

        // The query filter leaves deleted recipes out. Eaten-product records do not block: the diary,
        // nutrition, shopping and recipe queries still resolve a soft-deleted product. For the same reason
        // only recipes of the caller's current household block: nobody in it can change any other recipe.
        // ponytail: check-then-delete, a recipe saved in between slips through; lock if it matters.
        string[] creators = [command.UserId, .. access.HouseholdSubjects];
        var usedIn = await db.Recipes.AsNoTracking()
            .Where(r => creators.Contains(r.CreatedByUserId) && r.Ingredients.Any(i => i.ProductId == product.Id))
            .OrderBy(r => EF.Functions.Collate(r.Name, NameText.Collation))
            .Select(r => new { r.Name, r.CreatedByUserId, r.Visibility })
            .ToListAsync(ct);
        if (usedIn.Count > 0)
        {
            string[] visible = [.. usedIn.Where(r => access.CanRead(r.CreatedByUserId, r.Visibility)).Select(r => r.Name)];
            throw InUse.Refusal("This product is used in recipes and cannot be deleted", "recipes", visible, usedIn.Count - visible.Length);
        }

        product.SoftDelete(now);
        repository.Update(product);
        await unitOfWork.CommitAsync(ct);
    }
}
