namespace Household.Application.Commands.DeclineProfileTakeover;

using Shared.Abstractions.Cqrs;

/// <summary>Turns down a request to take over a managed profile. The owner can ask again.</summary>
/// <param name="RequestingAuthSubject">Auth subject of the caller.</param>
/// <param name="PersonId">The managed profile.</param>
public sealed record DeclineProfileTakeoverCommand(string RequestingAuthSubject, Guid PersonId) : ICommand;
