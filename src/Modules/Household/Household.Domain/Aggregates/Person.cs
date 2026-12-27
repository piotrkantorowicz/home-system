namespace Household.Domain.Aggregates;

using global::Household.Domain.Events;
using global::Household.Domain.Exceptions;
using global::Household.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// A human known to the system. Either linked to an Authentik account
/// (<see cref="AuthSubject"/> set) or <em>managed</em> — created by an adult for someone
/// who has no login yet, e.g. a child. A managed person can later be linked to a real
/// account via <see cref="LinkAuthSubject"/> without losing any history, because personal
/// data keys on the person id, never on the Authentik subject.
/// </summary>
public sealed class Person : AggregateRoot<PersonId>
{
    private const int MaxDisplayNameLength = 200;

    /// <summary>The name of an account's own person once its login has moved away; a person must have one.</summary>
    private const string MovedAccountName = "Moved account";

    private Person() { }

    /// <summary>Registers the person behind an OIDC login on their first sign-in.</summary>
    /// <param name="id">Identifier for the new person.</param>
    /// <param name="authSubject">The Authentik subject claim; required.</param>
    /// <param name="displayName">Name from the OIDC profile; falls back to the subject when blank.</param>
    /// <param name="email">Email from the OIDC profile, if present.</param>
    /// <param name="avatarUrl">Avatar from the OIDC profile, if present.</param>
    /// <exception cref="ArgumentException"><paramref name="authSubject"/> is blank.</exception>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public static Person RegisterFromLogin(
        PersonId id,
        string authSubject,
        string displayName,
        PersonEmail? email,
        string? avatarUrl,
        DateTime now)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(authSubject);

        var person = new Person
        {
            Id = id,
            AuthSubject = authSubject,
            DisplayName = NormaliseDisplayName(displayName, authSubject),
            Email = email,
            AvatarUrl = NullIfBlank(avatarUrl),
            IsManaged = false,
            CreatedAt = now,
        };

        person.RaiseDomainEvent(new PersonRegisteredDomainEvent(id, IsManaged: false));
        return person;
    }

    /// <summary>Creates a managed person (no login) — e.g. a child an adult logs data for.</summary>
    /// <param name="id">Identifier for the new person.</param>
    /// <param name="displayName">Name shown across the app; required.</param>
    /// <param name="email">Optional address a future login can be matched against.</param>
    /// <exception cref="HouseholdDomainException"><paramref name="displayName"/> is blank.</exception>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public static Person CreateManaged(PersonId id, string displayName, PersonEmail? email, DateTime now)
    {
        var person = new Person
        {
            Id = id,
            AuthSubject = null,
            DisplayName = NormaliseDisplayName(displayName, fallback: null),
            Email = email,
            AvatarUrl = null,
            IsManaged = true,
            HasJoinedHousehold = true,
            CreatedAt = now,
        };

        person.RaiseDomainEvent(new PersonRegisteredDomainEvent(id, IsManaged: true));
        return person;
    }

    /// <summary>The Authentik subject this person signs in as; <see langword="null"/> for a managed person.</summary>
    public string? AuthSubject { get; private set; }
    /// <summary>Name shown across the app; never blank, at most 200 characters.</summary>
    public string DisplayName { get; private set; } = default!;
    /// <summary>The person's email, if known; for a managed person it is the address a future login is matched against.</summary>
    public PersonEmail? Email { get; private set; }
    /// <summary>Avatar URL from the OIDC profile, if any.</summary>
    public string? AvatarUrl { get; private set; }
    /// <summary>True while the person has no login of their own and is maintained by an adult.</summary>
    public bool IsManaged { get; private set; }
    /// <summary>
    /// Whether the person is, or ever was, a member of a household. Personal data can only be written in one, so
    /// <see langword="false"/> means that nothing is stored under this person's id.
    /// </summary>
    public bool HasJoinedHousehold { get; private set; }
    /// <summary>
    /// The person behind an existing account that was asked to take over this managed profile and has to accept;
    /// <see langword="null"/> when the first sign-in with <see cref="Email"/> takes it over.
    /// </summary>
    public PersonId? TakeoverAccountId { get; private set; }
    /// <summary>Creation time, UTC.</summary>
    public DateTime CreatedAt { get; private set; }
    /// <summary>Time of the last profile or link change, UTC; <see langword="null"/> if never changed.</summary>
    public DateTime? UpdatedAt { get; private set; }
    /// <summary>
    /// Optimistic-concurrency token mapped to PostgreSQL's <c>xmin</c> system column (see <c>PersonConfiguration</c>) —
    /// never set by domain logic. Without it, an account could still take over a profile right after the owner withdrew
    /// the request, because each change would be saved without seeing the other.
    /// </summary>
    public uint Version { get; }

    /// <summary>Whether an Authentik account is attached.</summary>
    public bool IsLinked => AuthSubject is not null;

    /// <summary>Refreshes profile fields from the latest OIDC claims. No-op when nothing changed.</summary>
    /// <param name="displayName">Name from the OIDC profile; falls back to the subject when blank.</param>
    /// <param name="email">Email from the OIDC profile, if present.</param>
    /// <param name="avatarUrl">Avatar from the OIDC profile, if present.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public void RefreshProfile(string displayName, PersonEmail? email, string? avatarUrl, DateTime now)
    {
        var newName = NormaliseDisplayName(displayName, AuthSubject);
        var newAvatar = NullIfBlank(avatarUrl);

        if (newName == DisplayName
            && Equals(email, Email)
            && newAvatar == AvatarUrl)
        {
            return;
        }

        DisplayName = newName;
        Email = email;
        AvatarUrl = newAvatar;
        UpdatedAt = now;
    }

    /// <summary>
    /// Changes the name of a managed person; a no-op when the normalised name is unchanged. A linked person's name
    /// comes from their account and would be overwritten at their next sign-in, so it cannot be changed here.
    /// </summary>
    /// <param name="displayName">New name; trimmed and capped at 200 characters.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    /// <exception cref="HouseholdDomainException">The person is not managed, or <paramref name="displayName"/> is blank.</exception>
    public void Rename(string displayName, DateTime now)
    {
        if (!IsManaged)
            throw new HouseholdDomainException("Only a managed person can be renamed.");

        var newName = NormaliseDisplayName(displayName, fallback: null);
        if (newName == DisplayName)
            return;

        DisplayName = newName;
        UpdatedAt = now;
    }

    /// <summary>
    /// Records the email a managed person's future login will be matched against, so an
    /// adult can hand a child (or anyone) a real account without losing history. The link
    /// completes on that person's first sign-in — see <see cref="LinkAuthSubject"/> — or, when an account
    /// has the address already, once that account accepts: see <see cref="TakeOverWith"/>.
    /// </summary>
    /// <param name="email">The address the future login must present.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    /// <param name="existingAccount">The person who has the address already and must accept, if there is one.</param>
    /// <exception cref="ArgumentNullException"><paramref name="email"/> is null.</exception>
    /// <exception cref="HouseholdDomainException">The person is not managed, or is already linked.</exception>
    public void MarkPendingAccountLink(PersonEmail email, DateTime now, Person? existingAccount = null)
    {
        ArgumentNullException.ThrowIfNull(email);

        if (!IsManaged)
            throw new HouseholdDomainException("Only a managed person can be converted to a real account.") { Code = HouseholdErrorCodes.AlreadyHasAccount };

        if (IsLinked)
            throw new HouseholdDomainException("This person is already linked to an account.") { Code = HouseholdErrorCodes.AlreadyHasAccount };

        existingAccount?.EnsureCanTakeOver();

        Email = email;
        TakeoverAccountId = existingAccount?.Id;
        UpdatedAt = now;
    }

    /// <summary>
    /// Forgets the email a managed person's future login would be matched against, because the profile is given up. The
    /// address is then free for another profile, and a later sign-in cannot take this one over. A no-op for a linked person.
    /// It counts as a change also without an email, so that a request to add one at the same time is refused.
    /// </summary>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public void CancelPendingAccountLink(DateTime now)
    {
        if (!IsManaged)
            return;

        Email = null;
        TakeoverAccountId = null;
        UpdatedAt = now;
    }

    /// <summary>Records that the person became a member of a household. It stays recorded after they leave.</summary>
    public void RecordHouseholdMembership() => HasJoinedHousehold = true;

    /// <summary>
    /// Moves the login of the account that was asked to this managed person, who keeps their id, role and history. The
    /// account's own person stays behind without login, address, avatar and real name, because nobody can remove it.
    /// </summary>
    /// <param name="account">The person who accepts; must be the one in <see cref="TakeoverAccountId"/>.</param>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    /// <exception cref="ArgumentNullException"><paramref name="account"/> is null.</exception>
    /// <exception cref="HouseholdDomainException">Somebody else was asked, or the account may hold data of its own.</exception>
    public void TakeOverWith(Person account, DateTime now)
    {
        ArgumentNullException.ThrowIfNull(account);

        if (!IsManaged || TakeoverAccountId != account.Id || account.AuthSubject is not { } subject)
            throw new HouseholdDomainException("This account was not asked to take over that profile.") { Code = HouseholdErrorCodes.TakeoverRequestNotFound };

        account.EnsureCanTakeOver();

        // A copy: the storage refuses one address object that two people share.
        var email = PersonEmail.CreateOrNull(account.Email?.Value);
        LinkAuthSubject(subject, now);
        RefreshProfile(account.DisplayName, email, account.AvatarUrl, now);

        account.AuthSubject = null;
        account.Email = null;
        account.DisplayName = MovedAccountName;
        account.AvatarUrl = null;
        account.UpdatedAt = now;
    }

    /// <summary>Links a managed person to the Authentik account that just signed in as them and raises <see cref="PersonLinkedToAccountDomainEvent"/>.</summary>
    /// <param name="authSubject">The Authentik subject claim; required.</param>
    /// <exception cref="ArgumentException"><paramref name="authSubject"/> is blank.</exception>
    /// <exception cref="HouseholdDomainException">The person is already linked.</exception>
    /// <param name="now">Current time, UTC; supplied by the caller.</param>
    public void LinkAuthSubject(string authSubject, DateTime now)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(authSubject);

        if (IsLinked)
            throw new HouseholdDomainException("This person is already linked to an account.");

        AuthSubject = authSubject;
        IsManaged = false;
        TakeoverAccountId = null;
        UpdatedAt = now;
        RaiseDomainEvent(new PersonLinkedToAccountDomainEvent(Id, authSubject));
    }

    private void EnsureCanTakeOver()
    {
        if (HasJoinedHousehold)
            throw new HouseholdDomainException("An account that has been in a household can hold data of its own and cannot take over a profile.") { Code = HouseholdErrorCodes.AccountCannotTakeOver };
    }

    private static string NormaliseDisplayName(string displayName, string? fallback)
    {
        var candidate = displayName?.Trim();
        if (string.IsNullOrEmpty(candidate))
        {
            candidate = fallback?.Trim();
            if (string.IsNullOrEmpty(candidate))
                throw new HouseholdDomainException("A person must have a display name.");
        }

        return candidate.Length > MaxDisplayNameLength
            ? candidate[..MaxDisplayNameLength]
            : candidate;
    }

    private static string? NullIfBlank(string? value)
        => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
