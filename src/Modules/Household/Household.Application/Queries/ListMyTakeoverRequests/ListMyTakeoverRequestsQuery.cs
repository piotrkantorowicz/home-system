namespace Household.Application.Queries.ListMyTakeoverRequests;

using Shared.Abstractions.Cqrs;

/// <summary>Lists the managed profiles that an owner asked the caller to take over.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
public sealed record ListMyTakeoverRequestsQuery(string AuthSubject) : IQuery<IReadOnlyList<TakeoverRequestDto>>;
