namespace Household.Application.Queries.ListMyTakeoverRequests;

/// <summary>A managed profile that waits for the caller to accept.</summary>
/// <param name="PersonId">The managed profile.</param>
/// <param name="DisplayName">Name of the profile.</param>
/// <param name="HouseholdName">The household the profile belongs to.</param>
/// <param name="Role">Role name the profile has there.</param>
public sealed record TakeoverRequestDto(Guid PersonId, string DisplayName, string HouseholdName, string Role);
