namespace Budget.Application.Commands.VoidIncome;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>Voids income: it stops counting and can no longer be changed; history stays. Repeating a completed void adds no revision.</summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="IncomeId">The income.</param>
/// <param name="ClientRequestId">Idempotency key, generated once per logical submission.</param>
/// <param name="ExpectedRevision">The revision the caller last saw; a mismatch is a 409.</param>
/// <param name="Reason">Short reason, 1–200 characters.</param>
public sealed record VoidIncomeCommand(string AuthSubject, Guid IncomeId, Guid ClientRequestId, int ExpectedRevision, string Reason)
    : ICommand<IncomeMutationResult>;
