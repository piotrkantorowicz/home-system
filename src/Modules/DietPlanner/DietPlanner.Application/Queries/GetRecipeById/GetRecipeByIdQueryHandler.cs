namespace DietPlanner.Application.Queries.GetRecipeById;

using DietPlanner.Application.Households;
using DietPlanner.Application.Persistence;
using DietPlanner.Application.Queries.SearchRecipes;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class GetRecipeByIdQueryHandler
    : IQueryHandler<GetRecipeByIdQuery, RecipeDto?>
{
    private readonly IDietPlannerReadDbContext _dbContext;
    private readonly HouseholdRosterProvider _households;

    public GetRecipeByIdQueryHandler(IDietPlannerReadDbContext dbContext, HouseholdRosterProvider households)
    {
        _dbContext = dbContext;
        _households = households;
    }

    public async Task<RecipeDto?> HandleAsync(
        GetRecipeByIdQuery query, CancellationToken ct = default)
    {
        LibraryAccess access = await _households.GetLibraryAccessAsync(query.UserId, ct);
        var recipe = await access.Visible(_dbContext.Recipes.AsNoTracking())
            .Include(r => r.Ingredients)
            .Where(r => r.Id == RecipeId.From(query.Id))
            .FirstOrDefaultAsync(ct);

        if (recipe is null)
            return null;

        // Deleted products count too: a recipe outside the household does not stop a product from being deleted.
        var productIds = recipe.Ingredients.Select(i => i.ProductId).ToList();
        var products = await _dbContext.Products
            .AsNoTracking()
            .IgnoreQueryFilters()
            .Where(p => productIds.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, ct);

        return RecipeDtoMapper.ToDto(recipe, products, access);
    }
}
