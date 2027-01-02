namespace Budget.Application.Queries.GetMonthlyPlan;

using System.Globalization;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class GetMonthlyPlanQueryHandler(BudgetAccessService access, IBudgetReadDbContext db)
    : IQueryHandler<GetMonthlyPlanQuery, MonthlyPlanDto>
{
    public async Task<MonthlyPlanDto> HandleAsync(GetMonthlyPlanQuery query, CancellationToken ct = default)
    {
        List<ValidationError> errors = [];
        if (!BudgetMonth.TryParse(query.Month, out var month))
            errors.Add(new ValidationError(nameof(query.Month), "Month must be YYYY-MM."));
        var scope = query.Scope?.Trim().ToLowerInvariant();
        if (scope is not ("shared" or "personal"))
            errors.Add(new ValidationError(nameof(query.Scope), "Scope must be shared or personal."));
        if (errors.Count > 0)
            throw new CommandValidationException(nameof(GetMonthlyPlanQuery), errors);

        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var shared = scope == "shared";
        var owner = caller.RequireScopeOwner(shared, query.OwnerPersonId);
        var budget = await db.Budgets.AsNoTracking()
            .Where(b => b.HouseholdId == caller.HouseholdId)
            .Select(b => new { b.Id, b.Currency })
            .FirstOrDefaultAsync(ct)
            ?? throw new NotFoundException("Budget", caller.HouseholdId);

        var start = month.Start;
        var plan = await db.MonthlyPlans.AsNoTracking()
            .Where(p => p.BudgetId == budget.Id && p.OwnerPersonId == owner && p.MonthStart == start)
            .Select(p => new
            {
                p.Revision,
                p.ExpectedIncome,
                p.ExpectedContributions,
                p.ToSharedCosts,
                Categories = p.Categories.Select(c => new { c.Category, c.Amount }).ToList(),
            })
            .FirstOrDefaultAsync(ct);

        var accountIds = await db.AccountsInScope(caller, shared, query.OwnerPersonId).Select(a => a.Id).ToListAsync(ct);
        var spent = (await db.CategoryTotalsAsync(budget.Id, accountIds, start, month.NextStart, ct)).ToDictionary(c => c.Category, c => c.Spent);
        var income = await db.IncomeTotalAsync(caller, shared, query.OwnerPersonId, start, month.NextStart, ct);

        var planned = plan?.Categories.ToDictionary(c => c.Category, c => c.Amount) ?? [];
        var categories = planned.Keys.Union(spent.Keys)
            .OrderBy(c => c.Value, StringComparer.Ordinal)
            .Select(c =>
            {
                decimal? amount = planned.TryGetValue(c, out var value) ? value : null;
                var actual = spent.GetValueOrDefault(c);
                return new PlanCategoryDto(c.Value, F(amount), F(actual), F(amount - actual));
            })
            .ToList();

        var moneyIn = (plan?.ExpectedIncome ?? 0m) + (plan?.ExpectedContributions ?? 0m);
        var totalPlanned = planned.Values.Sum();
        var totalActual = spent.Values.Sum();
        return new MonthlyPlanDto(
            month.ToString(), shared ? "Shared" : "Personal", budget.Currency.ToString(), plan?.Revision,
            F(plan?.ExpectedIncome), F(plan?.ExpectedContributions), F(plan?.ToSharedCosts),
            F(moneyIn), F(totalPlanned), F(moneyIn - (plan?.ToSharedCosts ?? 0m) - totalPlanned),
            F(income), F(totalActual), F(totalPlanned - totalActual), categories);
    }

    private static string F(decimal value) => value.ToString("F2", CultureInfo.InvariantCulture);

    private static string? F(decimal? value) => value is { } amount ? F(amount) : null;
}
