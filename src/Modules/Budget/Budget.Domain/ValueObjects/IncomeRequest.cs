namespace Budget.Domain.ValueObjects;

/// <summary>
/// The normalised user inputs of one create/correct/void submission, stored with its revision so a retry is
/// recognised without a receipt table. Two submissions are the same request when every value is equal.
/// </summary>
/// <param name="Action">What the submission does, e.g. <c>Create</c>.</param>
/// <param name="Amount">Normalised money string, e.g. <c>12.30</c>; <see langword="null"/> for a void.</param>
/// <param name="ReceivedOn">Date the money came in; <see langword="null"/> for a void.</param>
/// <param name="Source">Normalised source; <see langword="null"/> for a void.</param>
/// <param name="Note">Normalised note; <see langword="null"/> when none.</param>
/// <param name="Visibility">Who can see it; only on a create, because it never changes.</param>
/// <param name="OwnerPersonId">Resolved owner of private income; only on a create.</param>
/// <param name="IncomeId">Target of a correction or void.</param>
/// <param name="ExpectedRevision">Revision the caller based a correction or void on.</param>
/// <param name="Reason">Trimmed reason of a correction or void.</param>
public sealed record IncomeRequest(
    string Action,
    string? Amount = null,
    DateOnly? ReceivedOn = null,
    string? Source = null,
    string? Note = null,
    string? Visibility = null,
    Guid? OwnerPersonId = null,
    Guid? IncomeId = null,
    int? ExpectedRevision = null,
    string? Reason = null);
