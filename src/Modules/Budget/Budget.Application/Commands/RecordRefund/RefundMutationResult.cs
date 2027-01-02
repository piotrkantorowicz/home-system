namespace Budget.Application.Commands.RecordRefund;

/// <summary>Outcome of recording or voiding a refund.</summary>
/// <param name="RefundId">The refund.</param>
/// <param name="Revision">Its revision now.</param>
/// <param name="Created"><see langword="false"/> for a retry and for a void.</param>
public sealed record RefundMutationResult(Guid RefundId, int Revision, bool Created);
