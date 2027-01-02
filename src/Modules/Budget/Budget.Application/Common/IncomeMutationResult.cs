namespace Budget.Application.Common;

/// <summary>Outcome of recording, correcting or voiding income, or of its replay.</summary>
/// <param name="IncomeId">The income.</param>
/// <param name="Revision">The revision this request produced.</param>
/// <param name="Created"><see langword="true"/> when this call recorded it; <see langword="false"/> for a change or a recognised retry.</param>
public sealed record IncomeMutationResult(Guid IncomeId, int Revision, bool Created);
