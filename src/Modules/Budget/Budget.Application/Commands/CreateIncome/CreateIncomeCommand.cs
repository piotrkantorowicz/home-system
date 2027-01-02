namespace Budget.Application.Commands.CreateIncome;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Records income. Private unless the caller asks for shared, and that choice is final. A retry with the same
/// <paramref name="ClientRequestId"/> and values returns the original result.
/// </summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="ClientRequestId">Idempotency key, generated once per logical submission.</param>
/// <param name="Amount">Positive decimal string, at most two decimals.</param>
/// <param name="ReceivedOn">Date the money came in.</param>
/// <param name="Source">Where it came from, 1–80 characters.</param>
/// <param name="Note">Optional note, at most 80 characters.</param>
/// <param name="Visibility"><c>Personal</c> (default) or <c>Household</c> (Owner/Adult only).</param>
/// <param name="OwnerPersonId">Private income only: the caller (default) or a member an adult manages.</param>
public sealed record CreateIncomeCommand(
    string AuthSubject,
    Guid ClientRequestId,
    string Amount,
    DateOnly ReceivedOn,
    string Source,
    string? Note = null,
    string? Visibility = null,
    Guid? OwnerPersonId = null) : ICommand<IncomeMutationResult>;
