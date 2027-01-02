namespace Budget.Application.Commands.SaveMonthlyPlan;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class SaveMonthlyPlanCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IMonthlyPlanRepository plans,
    IBudgetReadDbContext db,
    IBudgetUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<SaveMonthlyPlanCommand, MonthlyPlanResult>
{
    public async Task<MonthlyPlanResult> HandleAsync(SaveMonthlyPlanCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);

        // Shape was checked by SaveMonthlyPlanCommandValidator before the handler runs.
        if (!BudgetMonth.TryParse(command.Month, out var month))
            throw new InvalidOperationException("Unvalidated month.");
        var shared = string.Equals(command.Scope.Trim(), "shared", StringComparison.OrdinalIgnoreCase);
        var owner = caller.RequireScopeOwner(shared, command.OwnerPersonId);
        var amounts = ToAmounts(command);

        var budget = await budgets.GetByHouseholdAsync(caller.HouseholdId, ct)
            ?? throw new NotFoundException("Budget", caller.HouseholdId);

        // Queue concurrent writers of this plan; the loser then sees the winner's row.
        await plans.LockAsync(budget.Id, owner, month, ct);
        var plan = await plans.GetAsync(budget.Id, owner, month, ct);

        // A category archived since it was planned can stay in the plan; a new choice needs an active one.
        var added = amounts.Categories.Keys.Where(c => plan is null || plan.Categories.All(p => p.Category != c));
        (await db.ReadCategoriesAsync(budget.Id, ct)).EnsureUsable(added);

        var now = clock.GetUtcNow().UtcDateTime;
        if (plan is null)
        {
            if (command.ExpectedRevision is not null)
                throw new ConflictException("This plan no longer exists. Reload and try again.");

            plan = MonthlyPlan.Create(MonthlyPlanId.New(), budget.Id, owner, month, amounts, now);
            await plans.AddAsync(plan, ct);
        }
        else
        {
            if (command.ExpectedRevision is not { } expected)
                throw new ConflictException("This month already has a plan. Reload and try again.");

            plan.Change(amounts, expected, now);
        }

        await unitOfWork.CommitOrThrowConflictAsync(ct);

        return new MonthlyPlanResult(month.ToString(), plan.Revision);
    }

    private static PlannedAmounts ToAmounts(SaveMonthlyPlanCommand command) => new(
        ToMoney(command.ExpectedIncome),
        ToMoney(command.ExpectedContributions),
        ToMoney(command.ToSharedCosts),
        command.Categories.ToDictionary(c => ToCode(c.Category), c => ToMoney(c.Amount)!.Value));

    private static ExpenseCategoryCode ToCode(string text)
        => ExpenseCategoryCode.TryParse(text, out var code) ? code : throw new InvalidOperationException("Unvalidated category.");

    private static Money? ToMoney(string? text)
    {
        if (text is null)
            return null;

        return Money.TryParseNonNegative(text, out var money) ? money : throw new InvalidOperationException("Unvalidated amount.");
    }
}
