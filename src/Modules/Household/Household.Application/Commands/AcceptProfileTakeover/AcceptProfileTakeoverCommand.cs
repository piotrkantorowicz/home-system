namespace Household.Application.Commands.AcceptProfileTakeover;

using Shared.Abstractions.Cqrs;

/// <summary>Moves the caller's login to a managed profile that an owner asked them to take over.</summary>
/// <param name="RequestingAuthSubject">Auth subject of the caller.</param>
/// <param name="PersonId">The managed profile.</param>
public sealed record AcceptProfileTakeoverCommand(string RequestingAuthSubject, Guid PersonId) : ICommand;
