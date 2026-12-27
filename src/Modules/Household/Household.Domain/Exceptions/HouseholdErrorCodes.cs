namespace Household.Domain.Exceptions;

/// <summary>
/// The <c>code</c> a Household problem response carries. The UI maps each one to a translated text, so a value is
/// part of the API contract.
/// </summary>
public static class HouseholdErrorCodes
{
    /// <summary>The caller is not (or no longer) a member of the household.</summary>
    public const string NotMember = "household.not_member";

    /// <summary>The household does not exist (any more).</summary>
    public const string NotFound = "household.not_found";

    /// <summary>Only an owner may do this.</summary>
    public const string OwnerRequired = "household.owner_required";

    /// <summary>Only an owner or an adult may do this.</summary>
    public const string OwnerOrAdultRequired = "household.owner_or_adult_required";

    /// <summary>The household would be left without an owner.</summary>
    public const string LastOwner = "household.last_owner";

    /// <summary>A managed member or an invitation cannot get the owner role.</summary>
    public const string OwnerRoleNotAllowed = "household.owner_role_not_allowed";

    /// <summary>The person addressed is not a member of the household.</summary>
    public const string MemberNotFound = "household.member_not_found";

    /// <summary>The person addressed is already a member of this household.</summary>
    public const string AlreadyMember = "household.already_member";

    /// <summary>The person addressed belongs to another household.</summary>
    public const string PersonInOtherHousehold = "household.person_in_other_household";

    /// <summary>Somebody else already has the email address a managed member should sign in with.</summary>
    public const string EmailInUse = "household.email_in_use";

    /// <summary>The person addressed signs in with an account of their own, so there is nothing to prepare.</summary>
    public const string AlreadyHasAccount = "household.already_has_account";

    /// <summary>The address belongs to an account that is or was in a household, so it cannot take over a profile.</summary>
    public const string AccountCannotTakeOver = "household.account_cannot_take_over";

    /// <summary>The caller has no such request to take over a profile: it was withdrawn, or somebody else was asked.</summary>
    public const string TakeoverRequestNotFound = "household.takeover_request_not_found";

    /// <summary>Another request changed the same data first; nothing was saved, and trying again can work.</summary>
    public const string ChangedMeanwhile = "household.changed_meanwhile";

    /// <summary>The caller already belongs to a household.</summary>
    public const string AlreadyInHousehold = "household.already_in_household";

    /// <summary>There is already a pending invitation for this person or email.</summary>
    public const string DuplicateInvitation = "household.duplicate_invitation";

    /// <summary>The invitation has expired.</summary>
    public const string InvitationExpired = "household.invitation_expired";

    /// <summary>The invitation was already accepted, declined or revoked.</summary>
    public const string InvitationResolved = "household.invitation_resolved";

    /// <summary>There is no such invitation for the caller: it does not exist, or is addressed to somebody else.</summary>
    public const string InvitationNotFound = "household.invitation_not_found";
}
