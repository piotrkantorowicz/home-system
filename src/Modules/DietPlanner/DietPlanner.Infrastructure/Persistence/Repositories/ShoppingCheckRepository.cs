namespace DietPlanner.Infrastructure.Persistence.Repositories;

using DietPlanner.Domain.Ledgers;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class ShoppingCheckRepository(DietPlannerDbContext dbContext) : IShoppingCheckRepository
{
    public async Task CheckAsync(ShoppingCheck check, CancellationToken ct = default)
        => await dbContext.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO shopping_checks (scope_id, range_from, range_to, product_id, unit, checked_by_person_id, checked_at, checked_amount)
            VALUES ({check.ScopeId}, {check.RangeFrom}, {check.RangeTo}, {check.ProductId.Value}, {check.Unit}, {check.CheckedByPersonId}, {check.CheckedAt}, {check.CheckedAmount})
            ON CONFLICT (scope_id, range_from, range_to, product_id, unit) DO UPDATE
            SET checked_amount = EXCLUDED.checked_amount,
                checked_by_person_id = EXCLUDED.checked_by_person_id,
                checked_at = EXCLUDED.checked_at
            WHERE shopping_checks.checked_amount IS NOT NULL
              AND (EXCLUDED.checked_amount IS NULL OR EXCLUDED.checked_amount > shopping_checks.checked_amount)
            """, ct);

    public async Task UncheckAsync(
        Guid scopeId, DateOnly? rangeFrom, DateOnly? rangeTo, ProductId productId, string unit, CancellationToken ct = default)
    {
        var (lower, upper) = Range(rangeFrom, rangeTo);
        await dbContext.ShoppingChecks
            .Where(x => x.ScopeId == scopeId && x.RangeFrom == lower && x.RangeTo == upper && x.ProductId == productId && x.Unit == unit)
            .ExecuteDeleteAsync(ct);
    }

    public async Task ClearAsync(Guid scopeId, DateOnly? rangeFrom, DateOnly? rangeTo, CancellationToken ct = default)
    {
        var (lower, upper) = Range(rangeFrom, rangeTo);
        await dbContext.ShoppingChecks
            .Where(x => x.ScopeId == scopeId && x.RangeFrom == lower && x.RangeTo == upper)
            .ExecuteDeleteAsync(ct);
    }

    private static (DateOnly From, DateOnly To) Range(DateOnly? from, DateOnly? to)
        => (ShoppingCheck.Bound(from, DateOnly.MinValue), ShoppingCheck.Bound(to, DateOnly.MaxValue));
}
