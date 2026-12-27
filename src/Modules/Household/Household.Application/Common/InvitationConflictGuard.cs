namespace Household.Application.Common;

using System.Data.Common;
using Household.Domain.Abstractions;
using Household.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// Commits an invitation resolution (accept / decline / revoke) and translates a lost
/// optimistic-concurrency race into a business-rule violation. <c>HouseholdInvitation</c>
/// carries no in-memory lock, so two requests can both read it <c>Pending</c> and both try to
/// resolve it; the EF concurrency token (see <c>HouseholdInvitationConfiguration</c>) lets only the
/// first write through — the loser gets <see cref="HouseholdErrorCodes.ChangedMeanwhile"/> here instead of
/// silently overwriting the winner's outcome. Two accepts at once add the same member first, so there the
/// loser hits the unique index on the members instead.
/// </summary>
internal static class InvitationConflictGuard
{
    private const string UniqueViolation = "23505";
    private const string MemberIndex = "unique_household_person";

    public static async Task CommitOrThrowConflictAsync(this IHouseholdUnitOfWork unitOfWork, CancellationToken ct)
    {
        try
        {
            await unitOfWork.CommitAsync(ct);
        }
        catch (Exception ex) when (ex is HouseholdDomainException { Code: HouseholdErrorCodes.ChangedMeanwhile } || IsMemberAlreadyAdded(ex))
        {
            throw new HouseholdDomainException("This invitation was already resolved by someone else. Refresh and try again.") { Code = HouseholdErrorCodes.InvitationResolved };
        }
    }

    // Npgsql copies the error fields into Data; the Application layer does not reference Npgsql.
    private static bool IsMemberAlreadyAdded(Exception ex)
        => ex is DbUpdateException { InnerException: DbException { SqlState: UniqueViolation } error }
            && error.Data["ConstraintName"] as string == MemberIndex;
}
