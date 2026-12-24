namespace Budget.Application.Common;

using System.Linq.Expressions;
using Budget.Application.Queries.GetAccount;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>The one place envelope visibility is applied to queries, before filtering, counting and lookup.</summary>
internal static class AccountVisibilityFilter
{
    public static IQueryable<BudgetAccount> VisibleTo(this IQueryable<BudgetAccount> accounts, BudgetCaller caller)
    {
        var owners = caller.PersonalOwnerIds;
        var seesHousehold = caller.IsAdult;
        return accounts.Where(a =>
            (seesHousehold && a.Visibility == AccountVisibility.Household)
            || (a.Visibility == AccountVisibility.Personal && owners.Contains(a.OwnerPersonId)));
    }

    /// <summary>
    /// One side of the shared/mine choice, the same for the overview and the expense list, so their totals
    /// agree. Shared is household envelopes (adults only); otherwise one person's personal envelopes —
    /// the caller's, or for an adult a managed member's. Apply after <see cref="VisibleTo"/>.
    /// </summary>
    public static IQueryable<BudgetAccount> InScope(
        this IQueryable<BudgetAccount> accounts, BudgetCaller caller, bool shared, Guid? ownerPersonId)
    {
        if (shared)
        {
            if (!caller.IsAdult)
                throw new ForbiddenException("Only an owner or adult can see shared spending.");
            return accounts.Where(a => a.Visibility == AccountVisibility.Household);
        }

        Guid? owner = ownerPersonId ?? caller.PersonId;
        if (!caller.PersonalOwnerIds.Contains(owner))
            throw new ForbiddenException("You can only see your own spending or a member you manage.");
        return accounts.Where(a => a.Visibility == AccountVisibility.Personal && a.OwnerPersonId == owner);
    }

    public static readonly Expression<Func<BudgetAccount, AccountDto>> ToDto = a => new AccountDto(
        a.Id.Value, a.Name, a.Visibility.ToString(), a.OwnerPersonId, a.IsArchived, a.Revision, a.CreatedAt);

    public static AccountDto ToAccountDto(this BudgetAccount a) => new(
        a.Id.Value, a.Name, a.Visibility.ToString(), a.OwnerPersonId, a.IsArchived, a.Revision, a.CreatedAt);
}
