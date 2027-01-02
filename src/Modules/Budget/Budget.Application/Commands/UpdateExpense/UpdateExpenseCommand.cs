namespace Budget.Application.Commands.UpdateExpense;

using Budget.Application.Commands.CreateExpense;
using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Corrects an expense in place. The recorder cannot change. Participants and payer may
/// keep people who have since left, but cannot newly introduce ineligible ones.
/// </summary>
/// <param name="AuthSubject">Auth subject of the caller.</param>
/// <param name="ExpenseId">The expense.</param>
/// <param name="ClientRequestId">Idempotency key, generated once per logical submission.</param>
/// <param name="ExpectedRevision">The revision the caller last saw; a mismatch is a 409.</param>
/// <param name="Reason">Short reason, 1–200 characters.</param>
/// <param name="Amount">Positive decimal string, at most two decimals.</param>
/// <param name="OccurredOn">Purchase date.</param>
/// <param name="Category">Category code; <see langword="null"/> when <paramref name="Lines"/> are sent. Refused alone for a split expense.</param>
/// <param name="FundingSource"><c>Individual</c> (default) or <c>HouseholdFunds</c>.</param>
/// <param name="PaidByPersonId">Payer of an individually funded shared expense.</param>
/// <param name="ParticipantIds">Adults sharing the cost equally.</param>
/// <param name="Description">New optional short note, at most 80 characters; omitted or blank clears it.</param>
/// <param name="AccountId">Envelope to move it to, seen by the same people; omitted keeps the current one.</param>
/// <param name="Lines">The parts of a split expense, 1 to 20; one line undoes a split. Sent instead of <paramref name="Category"/>.</param>
/// <param name="Merchant">New merchant; omitted keeps the current one, blank clears it.</param>
public sealed record UpdateExpenseCommand(
    string AuthSubject,
    Guid ExpenseId,
    Guid ClientRequestId,
    int ExpectedRevision,
    string Reason,
    string Amount,
    DateOnly OccurredOn,
    string? Category,
    string? FundingSource,
    Guid? PaidByPersonId,
    IReadOnlyList<Guid>? ParticipantIds,
    string? Description = null,
    Guid? AccountId = null,
    IReadOnlyList<ExpenseLineInput>? Lines = null,
    string? Merchant = null) : ICommand<ExpenseMutationResult>;
