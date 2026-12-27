namespace DietPlanner.Infrastructure.Persistence.Repositories;

using DietPlanner.Application.Persistence;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class ProductRepository : IProductRepository
{
    private readonly DietPlannerDbContext _dbContext;

    public ProductRepository(DietPlannerDbContext dbContext)
        => _dbContext = dbContext;

    public async Task<Product?> GetByIdAsync(ProductId id, CancellationToken ct = default)
        => await _dbContext.Products.FirstOrDefaultAsync(x => x.Id == id, ct);

    public async Task<IReadOnlyList<Product>> GetByIdsAsync(
        IReadOnlyCollection<ProductId> ids, CancellationToken ct = default)
    {
        if (ids.Count == 0) return [];
        return await _dbContext.Products
            .Where(p => ids.Contains(p.Id))
            .ToListAsync(ct);
    }

    public async Task<Product?> GetByNameAsync(string name, string userId, CancellationToken ct = default)
        => await _dbContext.Products
            .FirstOrDefaultAsync(x => x.Name == name && x.CreatedByUserId == userId, ct);

    public async Task<IReadOnlyList<Product>> GetByNamesAsync(
        IReadOnlyCollection<string> names, string userId, CancellationToken ct = default)
    {
        if (names.Count == 0) return [];
        var wanted = names.ToHashSet(StringComparer.OrdinalIgnoreCase);
        string[] candidates = [.. wanted];
        // The database folds both sides with one collation: C# lowers some letters differently, and under a C
        // locale lower() and upper() leave non-ASCII letters as they are.
        var products = await _dbContext.Products
#pragma warning disable CA1304, CA1311, CA1862 // REASON: translated to SQL upper(); EF cannot translate ToUpperInvariant or a StringComparison overload
            .Where(x => x.CreatedByUserId == userId && candidates.Any(name =>
                EF.Functions.Collate(name, NameText.Collation).ToUpper()
                    == EF.Functions.Collate(x.Name, NameText.Collation).ToUpper()))
#pragma warning restore CA1304, CA1311, CA1862
            .OrderBy(x => x.CreatedAt)
            .ToListAsync(ct);
        // ICU upper() also equates ß with SS, which the import does not.
        return [.. products.Where(x => wanted.Contains(x.Name))];
    }

    public async Task AddAsync(Product product, CancellationToken ct = default)
        => await _dbContext.Products.AddAsync(product, ct);

    public void Update(Product product)
        => _dbContext.Products.Update(product);

    public void Delete(Product product)
        => _dbContext.Products.Remove(product);
}
