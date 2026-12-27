namespace Household.Domain.Abstractions;

using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;

/// <summary>
/// Write-side access to <see cref="Person"/> aggregates. Persons are never deleted. Queries bypass
/// this and read the DbContext directly.
/// </summary>
public interface IPersonRepository
{
    /// <summary>
    /// Serialises the changes that decide which person an account signs in as, and whether that person has a household,
    /// until the ambient transaction ends (a transaction-scoped advisory lock). Call it before the lookup they depend on.
    /// </summary>
    /// <param name="authSubject">The subject claim.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    Task LockAuthSubjectAsync(string authSubject, CancellationToken ct = default);

    /// <summary>Loads a person by identifier for mutation.</summary>
    /// <param name="id">The identifier.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    /// <returns>The tracked person, or <see langword="null"/> when it does not exist.</returns>
    Task<Person?> GetByIdAsync(PersonId id, CancellationToken ct = default);

    /// <summary>Finds the person linked to an Authentik account — the lookup every sign-in starts with.</summary>
    /// <param name="authSubject">The subject claim.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    /// <returns>The tracked person, or <see langword="null"/> on a first sign-in.</returns>
    Task<Person?> GetByAuthSubjectAsync(string authSubject, CancellationToken ct = default);

    /// <summary>
    /// Finds the person recorded under an email, used to resolve invitations. An account comes before a managed person
    /// that waits for it. A managed person without a household is left out: the invitation is for whoever signs in.
    /// </summary>
    /// <param name="email">The normalised address.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    /// <returns>The tracked person, or <see langword="null"/>.</returns>
    Task<Person?> GetByEmailAsync(PersonEmail email, CancellationToken ct = default);

    /// <summary>
    /// Finds the managed person whose first sign-in is expected with this email. An account with the same email is not
    /// returned: it would hide the managed person. Nor is a managed person that waits for an existing account to accept:
    /// a new login with the same address must not get that profile.
    /// Somebody who is no member of a household is left out too: they were removed, and nobody signs in as them.
    /// </summary>
    /// <param name="email">The normalised address.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    /// <returns>The tracked person, or <see langword="null"/>.</returns>
    Task<Person?> GetManagedByEmailAsync(PersonEmail email, CancellationToken ct = default);

    /// <summary>Loads those of the given people who are managed.</summary>
    /// <param name="ids">The people to look at.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    /// <returns>The tracked people; the others are left out.</returns>
    Task<IReadOnlyList<Person>> GetManagedAsync(IReadOnlyCollection<PersonId> ids, CancellationToken ct = default);

    /// <summary>
    /// Finds everybody but <paramref name="personId"/> who has this email. Several people can have the same one, because a
    /// new account registers a new person, so <see cref="GetByEmailAsync"/> does not answer this.
    /// A managed person without a household is left out: nobody signs in as them, so the address is free.
    /// </summary>
    /// <param name="email">The normalised address.</param>
    /// <param name="personId">The person who may have it.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    /// <returns>The tracked people; empty when the address is free.</returns>
    Task<IReadOnlyList<Person>> GetOthersByEmailAsync(PersonEmail email, PersonId personId, CancellationToken ct = default);

    /// <summary>
    /// Finds the subjects of the accounts with this email, for <see cref="LockAuthSubjectAsync"/>. It loads nobody: a
    /// person loaded before the lock would still show their state from then.
    /// </summary>
    /// <param name="email">The normalised address.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    /// <returns>The subjects in a fixed order; empty when no account has the address.</returns>
    Task<IReadOnlyList<string>> GetAuthSubjectsByEmailAsync(PersonEmail email, CancellationToken ct = default);

    /// <summary>Loads the managed people that wait for this account to accept taking them over.</summary>
    /// <param name="accountId">The person behind the account.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    /// <returns>The tracked people.</returns>
    Task<IReadOnlyList<Person>> GetTakeoverRequestsAsync(PersonId accountId, CancellationToken ct = default);

    /// <summary>Stages a new person; it is written when the unit of work commits.</summary>
    /// <param name="person">The person to add.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    Task AddAsync(Person person, CancellationToken ct = default);
}
