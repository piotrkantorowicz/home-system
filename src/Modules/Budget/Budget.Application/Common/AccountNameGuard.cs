namespace Budget.Application.Common;

using Budget.Application.Persistence;
using Budget.Domain.Exceptions;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>Keeps envelope names distinguishable for the person choosing one.</summary>
internal static class AccountNameGuard
{
    /// <summary>The <c>code</c> of the 422 for a name that is already in use.</summary>
    public const string DuplicateNameCode = "budget.duplicate_envelope_name";

    /// <summary>
    /// Rejects a name of another envelope the caller can see, archived ones included, ignoring case and outer
    /// spaces. A clash with an envelope the caller cannot see is allowed: refusing it would reveal that it exists.
    /// </summary>
    public static async Task EnsureNameIsFreeAsync(
        this IBudgetReadDbContext db, BudgetCaller caller, BudgetId budgetId, string name, BudgetAccountId? except, CancellationToken ct)
    {
        // Compared here and not in SQL, where ignoring case depends on the database's locale.
        var taken = await db.BudgetAccounts.AsNoTracking()
            .Where(a => a.BudgetId == budgetId)
            .VisibleTo(caller)
            .Select(a => new { a.Id, a.Name })
            .ToListAsync(ct);

        var trimmed = name.Trim();
        if (taken.Any(a => a.Id != except && string.Equals(a.Name, trimmed, StringComparison.OrdinalIgnoreCase)))
            throw new BudgetDomainException("Another envelope already has this name. Archived envelopes count too.") { Code = DuplicateNameCode };
    }
}
