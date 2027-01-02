namespace Budget.Application.Common;

using System.Globalization;
using System.Linq.Expressions;
using Budget.Application.Persistence;
using Budget.Application.Queries.GetIncome;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>Visibility and projection shared by every income read.</summary>
internal static class IncomeReadExtensions
{
    /// <summary>Income the caller may see, under the same rules as envelopes. Applied before any filter, count or sum.</summary>
    public static IQueryable<Income> IncomesVisibleTo(this IBudgetReadDbContext db, BudgetCaller caller)
    {
        var owners = caller.PersonalOwnerIds;
        var seesShared = caller.IsAdult;
        return db.Incomes.AsNoTracking()
            .Where(i => db.Budgets.Any(b => b.Id == i.BudgetId && b.HouseholdId == caller.HouseholdId))
            .Where(i => (seesShared && i.Visibility == AccountVisibility.Household)
                || (i.Visibility == AccountVisibility.Personal && owners.Contains(i.OwnerPersonId)));
    }

    /// <summary>One side of the shared/mine choice; never both, so private income cannot enter a shared total.</summary>
    public static IQueryable<Income> InScope(this IQueryable<Income> incomes, BudgetCaller caller, bool shared, Guid? ownerPersonId)
    {
        if (caller.RequireScopeOwner(shared, ownerPersonId) is not { } owner)
            return incomes.Where(i => i.Visibility == AccountVisibility.Household);

        return incomes.Where(i => i.Visibility == AccountVisibility.Personal && i.OwnerPersonId == owner);
    }

    public static readonly Expression<Func<Income, IncomeRow>> ToRow = i => new IncomeRow(
        i.Id.Value, i.Amount, i.ReceivedOn, i.Source, i.Note, i.Visibility.ToString(), i.OwnerPersonId,
        i.AddedByPersonId, i.AddedByDisplayName, i.Revision, i.CreatedAt, i.IsVoided);

    /// <summary>Maps a row to its DTO, with the recorder's current name when they are still a member.</summary>
    public static IncomeDto ToDto(this IncomeRow r, BudgetCaller caller) => new(
        r.Id, r.Amount.ToString("F2", CultureInfo.InvariantCulture), r.ReceivedOn, r.Source, r.Note, r.Visibility, r.OwnerPersonId,
        r.AddedByPersonId, caller.FindMember(r.AddedByPersonId)?.DisplayName ?? r.AddedByDisplayName, r.Revision, r.CreatedAt, r.IsVoided);
}

internal sealed record IncomeRow(
    Guid Id, decimal Amount, DateOnly ReceivedOn, string Source, string? Note, string Visibility, Guid? OwnerPersonId,
    Guid AddedByPersonId, string AddedByDisplayName, int Revision, DateTime CreatedAt, bool IsVoided);
