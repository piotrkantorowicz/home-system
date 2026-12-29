namespace Notifications.IntegrationTests.Infrastructure;

using Household.Contracts.Interfaces;

/// <summary>Nobody has a household: these tests start no Household database, and the host looks one up on every request.</summary>
internal sealed class NoHouseholdQueryService : IHouseholdQueryService
{
    public Task<HouseholdContext?> GetHouseholdContextForUserAsync(string authSubject, CancellationToken ct = default)
        => Task.FromResult<HouseholdContext?>(null);

    public Task<string?> GetAuthSubjectForPersonAsync(Guid personId, CancellationToken ct = default)
        => Task.FromResult<string?>(null);

    public Task<string?> GetLanguageForAccountAsync(string authSubject, CancellationToken ct = default)
        => Task.FromResult<string?>(null);
}
