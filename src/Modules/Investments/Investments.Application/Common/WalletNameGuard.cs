namespace Investments.Application.Common;

using Investments.Application.Persistence;
using Investments.Domain.Exceptions;
using Investments.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>Keeps wallet names distinguishable for the person choosing one.</summary>
internal static class WalletNameGuard
{
    /// <summary>The <c>code</c> of the 422 for a name that is already in use.</summary>
    public const string DuplicateNameCode = "investments.duplicate_wallet_name";

    /// <summary>
    /// Rejects a name of another wallet the caller can see, archived ones included, ignoring case and outer
    /// spaces. A clash with a wallet the caller cannot see is allowed: refusing it would reveal that it exists.
    /// </summary>
    public static async Task EnsureNameIsFreeAsync(
        this IInvestmentsReadDbContext db, InvestmentsCaller caller, string name, WalletId? except, CancellationToken ct)
    {
        // Compared here and not in SQL, where ignoring case depends on the database's locale.
        var taken = await db.Wallets.AsNoTracking()
            .VisibleTo(caller)
            .Select(w => new { w.Id, w.Name })
            .ToListAsync(ct);

        var trimmed = name.Trim();
        if (taken.Any(w => w.Id != except && string.Equals(w.Name, trimmed, StringComparison.OrdinalIgnoreCase)))
            throw new InvestmentsDomainException("Another wallet already has this name. Archived wallets count too.") { Code = DuplicateNameCode };
    }
}
