namespace Budget.Application.Queries.ListRecurringEntries;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Cqrs;

/// <summary>Handles <see cref="ListRecurringEntriesQuery"/>.</summary>
/// <param name="access">Resolves the caller.</param>
/// <param name="db">Read context.</param>
/// <param name="clock">Bounds how far ahead a month can be.</param>
internal sealed class ListRecurringEntriesQueryHandler(BudgetAccessService access, IBudgetReadDbContext db, TimeProvider clock)
    : IQueryHandler<ListRecurringEntriesQuery, IReadOnlyList<RecurringEntryDto>>
{
    /// <inheritdoc />
    public async Task<IReadOnlyList<RecurringEntryDto>> HandleAsync(ListRecurringEntriesQuery query, CancellationToken ct = default)
    {
        var shared = RecurringReadExtensions.ParseScope(nameof(ListRecurringEntriesQuery), query.Scope);
        // One day of slack: the month can have begun for the user but not in UTC.
        var latest = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime).AddDays(1).AddMonths(ListRecurringEntriesQuery.MaxMonthsAhead);
        if (!BudgetMonth.TryParse(query.Month, out var month) || month.Start > latest)
        {
            throw new CommandValidationException(nameof(ListRecurringEntriesQuery),
                [new ValidationError(nameof(query.Month), $"Month must be YYYY-MM and at most {ListRecurringEntriesQuery.MaxMonthsAhead} months ahead.")]);
        }

        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var (start, next) = (month.Start, month.NextStart);

        // The dates are calculated, so this reads the records themselves and not a projection.
        var recurring = await db.RecurringInScope(caller, shared, query.OwnerPersonId)
            .Where(r => r.StartsOn < next)
            .AsSplitQuery()
            .ToListAsync(ct);

        return
        [
            .. recurring
                .SelectMany(r => r.Undecided(next.AddDays(-1))
                    .Select(dueOn => new RecurringEntryDto(r.Id.Value, dueOn, "Undecided", null))
                    .Concat(r.Entries
                        .Where(e => e.DueOn >= start && e.DueOn < next)
                        .Select(e => new RecurringEntryDto(r.Id.Value, e.DueOn, e.Status.ToString(), e.ExpenseId?.Value))))
                .OrderBy(e => e.DueOn).ThenBy(e => e.RecurringExpenseId),
        ];
    }
}
