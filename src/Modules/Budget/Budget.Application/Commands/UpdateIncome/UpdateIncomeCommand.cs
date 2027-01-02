namespace Budget.Application.Commands.UpdateIncome;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>Corrects income in place and keeps the old state in its history. Private or shared cannot be changed.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="IncomeId">The income.</param>
/// <param name="ClientRequestId">Idempotency key, generated once per logical submission.</param>
/// <param name="ExpectedRevision">The revision the caller last saw; a mismatch is a 409.</param>
/// <param name="Reason">Short reason, 1–200 characters.</param>
/// <param name="Amount">Positive decimal string, at most two decimals.</param>
/// <param name="ReceivedOn">Date the money came in.</param>
/// <param name="Source">Where it came from, 1–80 characters.</param>
/// <param name="Note">New note, at most 80 characters; omitted or blank clears it.</param>
public sealed record UpdateIncomeCommand(
    string AuthSubject,
    Guid IncomeId,
    Guid ClientRequestId,
    int ExpectedRevision,
    string Reason,
    string Amount,
    DateOnly ReceivedOn,
    string Source,
    string? Note = null) : ICommand<IncomeMutationResult>;
