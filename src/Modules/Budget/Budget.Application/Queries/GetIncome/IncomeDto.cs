namespace Budget.Application.Queries.GetIncome;

/// <summary>Income as seen by an authorised caller.</summary>
/// <param name="Id">Income identifier.</param>
/// <param name="Amount">Decimal string with two fractional digits.</param>
/// <param name="ReceivedOn">Date the money came in.</param>
/// <param name="Source">Where it came from.</param>
/// <param name="Note">Optional note.</param>
/// <param name="Visibility"><c>Household</c> (shared by the adults) or <c>Personal</c> (private); fixed after saving.</param>
/// <param name="OwnerPersonId">Whose private income it is; <see langword="null"/> for shared income.</param>
/// <param name="AddedByPersonId">Who recorded it.</param>
/// <param name="AddedByDisplayName">Current roster name when the recorder is a member, else the stored snapshot.</param>
/// <param name="Revision">Current revision number.</param>
/// <param name="CreatedAt">Creation time, UTC.</param>
/// <param name="IsVoided">Voided income no longer counts and cannot be changed.</param>
/// <param name="History">Immutable revision history, oldest first; only on the detail response.</param>
public sealed record IncomeDto(
    Guid Id,
    string Amount,
    DateOnly ReceivedOn,
    string Source,
    string? Note,
    string Visibility,
    Guid? OwnerPersonId,
    Guid AddedByPersonId,
    string AddedByDisplayName,
    int Revision,
    DateTime CreatedAt,
    bool IsVoided,
    IReadOnlyList<IncomeRevisionDto>? History = null);
