namespace Budget.Application.Common;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Household.Contracts.Interfaces;
using Shared.Abstractions.Core.Domain;

/// <summary>The authenticated caller resolved against their current household.</summary>
/// <param name="HouseholdId">The caller's household.</param>
/// <param name="PersonId">The caller's person identifier — never taken from a request body.</param>
/// <param name="Role">The caller's household role name.</param>
/// <param name="Members">The household roster as of this request.</param>
internal sealed record BudgetCaller(Guid HouseholdId, Guid PersonId, string Role, IReadOnlyList<HouseholdContextMember> Members)
{
    /// <summary>Members currently managed (login-less); adults may act for them.</summary>
    public IEnumerable<Guid> ManagedPersonIds => Members.Where(m => m.IsManaged).Select(m => m.PersonId);

    /// <summary>The caller as a name-snapshotted reference.</summary>
    public PersonRef Self => new(PersonId, Members.FirstOrDefault(m => m.PersonId == PersonId)?.DisplayName ?? "Unknown");

    /// <summary>Current Owner/Adult members: the people who may pay for or share an expense.</summary>
    public IEnumerable<HouseholdContextMember> Adults => Members.Where(m => m.Role is "Owner" or "Adult");

    /// <summary>Resolves a current Owner/Adult member (eligible payer or participant), or <see langword="null"/>.</summary>
    /// <param name="personId">The person.</param>
    public PersonRef? FindAdult(Guid personId)
        => Adults.FirstOrDefault(m => m.PersonId == personId) is { } m
            ? new PersonRef(m.PersonId, m.DisplayName)
            : null;

    /// <summary>Resolves any current member (e.g. a personal envelope's owner), or <see langword="null"/>.</summary>
    /// <param name="personId">The person.</param>
    public PersonRef? FindMember(Guid personId)
        => Members.FirstOrDefault(m => m.PersonId == personId) is { } m ? new PersonRef(m.PersonId, m.DisplayName) : null;

    /// <summary>Whether the caller is an Owner or Adult — the only roles with shared-money access.</summary>
    public bool IsAdult => Role is "Owner" or "Adult";

    /// <summary>
    /// People whose personal envelopes the caller may see and manage: themselves, plus current
    /// managed members for an adult. Another independent person's envelopes are never included.
    /// </summary>
    public IReadOnlyList<Guid?> PersonalOwnerIds
        => IsAdult ? [PersonId, .. ManagedPersonIds.Cast<Guid?>()] : [PersonId];

    /// <summary>Whether the caller may see and manage the envelope. Callers must already be Owner/Adult/Child.</summary>
    /// <param name="account">The envelope.</param>
    public bool CanAccess(BudgetAccount account) => CanAccess(account.Visibility, account.OwnerPersonId);

    /// <summary>Whether the caller may see and manage something with this visibility. Callers must already be Owner/Adult/Child.</summary>
    /// <param name="visibility">Shared by the adults, or private.</param>
    /// <param name="ownerPersonId">The owner of something private.</param>
    public bool CanAccess(AccountVisibility visibility, Guid? ownerPersonId)
        => visibility == AccountVisibility.Household
            ? IsAdult
            : PersonalOwnerIds.Contains(ownerPersonId);

    /// <summary>
    /// Checks the shared/mine choice of a list or a total: <see langword="null"/> for shared (adults only), otherwise
    /// the one person whose private records are meant — the caller, or for an adult a managed member.
    /// </summary>
    /// <param name="shared">Whether the shared side was chosen.</param>
    /// <param name="ownerPersonId">Whose private side; the caller when omitted.</param>
    /// <exception cref="ForbiddenException">The caller may not see that side.</exception>
    public Guid? RequireScopeOwner(bool shared, Guid? ownerPersonId)
    {
        if (shared)
            return IsAdult ? null : throw new ForbiddenException("Only an owner or adult can see shared money.");

        Guid owner = ownerPersonId ?? PersonId;
        return PersonalOwnerIds.Contains(owner)
            ? owner
            : throw new ForbiddenException("You can only see your own money or that of a member you manage.");
    }
}
