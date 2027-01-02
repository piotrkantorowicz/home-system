namespace Budget.Application.Common;

/// <summary>Income as the queries read it, before the amount is written out and the recorder's name is looked up.</summary>
internal sealed record IncomeRow(
    Guid Id, decimal Amount, DateOnly ReceivedOn, string Source, string? Note, string Visibility, Guid? OwnerPersonId,
    Guid AddedByPersonId, string AddedByDisplayName, int Revision, DateTime CreatedAt, bool IsVoided);
