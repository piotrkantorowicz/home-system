namespace Household.Application.Commands.RenameManagedMember;

using Shared.Abstractions.Cqrs;

/// <summary>
/// Changes the name of a managed member. Owner or adult, as for adding one. The person stays the same, so what is planned and logged for them is kept.
/// </summary>
/// <param name="RequestingAuthSubject">Auth subject of the caller; must be an owner or adult of the household or the command fails with a forbidden error.</param>
/// <param name="HouseholdId">The household acted on.</param>
/// <param name="PersonId">The managed member to rename.</param>
/// <param name="DisplayName">The new name; required.</param>
public sealed record RenameManagedMemberCommand(
    string RequestingAuthSubject,
    Guid HouseholdId,
    Guid PersonId,
    string DisplayName) : ICommand;
