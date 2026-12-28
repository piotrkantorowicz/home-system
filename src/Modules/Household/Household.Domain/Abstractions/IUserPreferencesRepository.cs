namespace Household.Domain.Abstractions;

using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;

/// <summary>Loads and adds the preferences of accounts.</summary>
public interface IUserPreferencesRepository
{
    /// <summary>The account's preferences, or <see langword="null"/> when nothing was saved yet.</summary>
    /// <param name="id">The account.</param>
    /// <param name="ct">Cancellation token.</param>
    Task<UserPreferences?> GetAsync(UserPreferencesId id, CancellationToken ct = default);

    /// <summary>Adds the preferences of an account that had none.</summary>
    /// <param name="preferences">The preferences to add.</param>
    /// <param name="ct">Cancellation token.</param>
    Task AddAsync(UserPreferences preferences, CancellationToken ct = default);
}
