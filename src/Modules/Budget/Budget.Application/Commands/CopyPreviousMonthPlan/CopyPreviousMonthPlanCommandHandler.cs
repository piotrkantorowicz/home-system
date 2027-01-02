namespace Budget.Application.Commands.CopyPreviousMonthPlan;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class CopyPreviousMonthPlanCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IMonthlyPlanRepository plans,
    IBudgetReadDbContext db,
    IBudgetUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<CopyPreviousMonthPlanCommand, MonthlyPlanResult>
{
    public async Task<MonthlyPlanResult> HandleAsync(CopyPreviousMonthPlanCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);

        // Shape was checked by CopyPreviousMonthPlanCommandValidator before the handler runs.
        if (!BudgetMonth.TryParse(command.Month, out var month))
            throw new InvalidOperationException("Unvalidated month.");
        var shared = string.Equals(command.Scope.Trim(), "shared", StringComparison.OrdinalIgnoreCase);
        var owner = caller.RequireScopeOwner(shared, command.OwnerPersonId);

        var budget = await budgets.GetByHouseholdAsync(caller.HouseholdId, ct)
            ?? throw new NotFoundException("Budget", caller.HouseholdId);

        // Read after locking, so what another request just saved is seen here and left alone.
        await plans.LockAsync(budget.Id, owner, month, ct);
        var plan = await plans.GetAsync(budget.Id, owner, month, ct);
        if (await plans.GetAsync(budget.Id, owner, month.Previous, ct) is not { } previous)
            return new MonthlyPlanResult(month.ToString(), plan?.Revision);

        var active = (await db.ReadCategoriesAsync(budget.Id, ct)).Where(c => !c.IsArchived).Select(c => c.Code).ToHashSet();
        var amounts = previous.Amounts;
        var source = amounts with { Categories = amounts.Categories.Where(c => active.Contains(c.Key.Value)).ToDictionary() };

        if (source.IsEmpty)
            return new MonthlyPlanResult(month.ToString(), plan?.Revision);

        var now = clock.GetUtcNow().UtcDateTime;
        if (plan is null)
        {
            plan = MonthlyPlan.Create(MonthlyPlanId.New(), budget.Id, owner, month, source, now);
            await plans.AddAsync(plan, ct);
        }
        else if (!plan.FillFrom(source, now))
        {
            return new MonthlyPlanResult(month.ToString(), plan.Revision);
        }

        await unitOfWork.CommitOrThrowConflictAsync(ct);

        return new MonthlyPlanResult(month.ToString(), plan.Revision);
    }
}
