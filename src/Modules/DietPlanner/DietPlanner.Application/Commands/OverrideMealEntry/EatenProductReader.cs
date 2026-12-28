namespace DietPlanner.Application.Commands.OverrideMealEntry;

using DietPlanner.Application.Households;
using DietPlanner.Domain.Entities;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;

/// <summary>Turns entered product lines into domain values, and checks that the caller may use the products.</summary>
internal static class EatenProductReader
{
    /// <summary>Converts the lines in their order, and refuses a product that is gone or that the caller cannot see.</summary>
    /// <param name="repository">Loads the products.</param>
    /// <param name="library">What the caller can see.</param>
    /// <param name="lines">The lines as entered.</param>
    /// <param name="recorded">Lines already on the entry.</param>
    /// <param name="ct">Propagates cancellation to the query.</param>
    public static async Task<List<(ProductId ProductId, decimal Amount, string Unit)>> ReadAsync(
        IProductRepository repository,
        LibraryAccess library,
        IReadOnlyList<ActualProductInput> lines,
        IReadOnlyCollection<MealEntryActualProduct> recorded,
        CancellationToken ct)
    {
        var entered = lines.Select(p => (ProductId: ProductId.From(p.ProductId), p.Amount, p.Unit)).ToList();
        if (entered.Count == 0) return entered;

        var productIds = entered.Select(p => p.ProductId).Distinct().ToList();
        var products = await repository.GetByIdsAsync(productIds, ct);

        // A line already on the entry stays valid although the caller can no longer see its product, such as another
        // person's private one that the diary shows without a name. A deleted product is not found, so it is refused.
        var recordedIds = recorded.Select(p => p.ProductId).ToHashSet();
        var kept = products.Select(p => p.Id).Where(recordedIds.Contains);
        library.DemandReadable(products, productIds.Except(kept));
        return entered;
    }
}
