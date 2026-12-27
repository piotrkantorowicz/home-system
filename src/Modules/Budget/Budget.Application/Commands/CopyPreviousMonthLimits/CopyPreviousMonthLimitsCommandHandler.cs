namespace Budget.Application.Commands.CopyPreviousMonthLimits;

using System.Globalization;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Application.Queries.ListLimits;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

internal sealed class CopyPreviousMonthLimitsCommandHandler(
    BudgetAccessService access,
    IBudgetReadDbContext db,
    IMonthlyLimitRepository limits,
    IBudgetUnitOfWork unitOfWork,
    TimeProvider clock) : ICommandHandler<CopyPreviousMonthLimitsCommand, IReadOnlyList<MonthlyLimitDto>>
{
    public async Task<IReadOnlyList<MonthlyLimitDto>> HandleAsync(CopyPreviousMonthLimitsCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);

        // Shape was checked by CopyPreviousMonthLimitsCommandValidator before the handler runs.
        if (!BudgetMonth.TryParse(command.Month, out var month))
            throw new InvalidOperationException("Unvalidated month.");
        var shared = string.Equals(command.Scope.Trim(), "shared", StringComparison.OrdinalIgnoreCase);

        // The summary's own visibility and scope rules: nothing outside what the caller sees there is read.
        var accounts = await db.BudgetAccounts.AsNoTracking()
            .Where(a => db.Budgets.Any(b => b.Id == a.BudgetId && b.HouseholdId == caller.HouseholdId))
            .VisibleTo(caller)
            .InScope(caller, shared, command.OwnerPersonId)
            .Where(a => !a.IsArchived)
            .ToListAsync(ct);

        var previous = (await limits.ListAsync([.. accounts.Select(a => a.Id)], month.Previous, ct))
            .ToDictionary(l => l.BudgetAccountId);
        BudgetAccount[] sources = [.. accounts.Where(a => previous.ContainsKey(a.Id)).OrderBy(a => a.Id.Value)];

        // The same locks as setting one limit, always in this order so two copies cannot deadlock. Read after
        // locking, so a limit another request just set is seen here and left alone.
        foreach (var account in sources)
            await limits.LockAsync(account.Id, month, ct);
        var taken = (await limits.ListAsync([.. sources.Select(a => a.Id)], month, ct))
            .Select(l => l.BudgetAccountId)
            .ToHashSet();

        var now = clock.GetUtcNow().UtcDateTime;
        List<MonthlyLimit> added = [];
        foreach (var account in sources.Where(a => !taken.Contains(a.Id)))
        {
            var limit = MonthlyLimit.Create(
                MonthlyLimitId.New(), account, month, Money.FromDecimal(previous[account.Id].Amount), now);
            await limits.AddAsync(limit, ct);
            added.Add(limit);
        }

        await unitOfWork.CommitAsync(ct);

        return [.. added.Select(l => new MonthlyLimitDto(
            l.BudgetAccountId.Value, month.ToString(), l.Amount.ToString("F2", CultureInfo.InvariantCulture), l.Revision))];
    }
}
