namespace Budget.Application.Commands.ConfirmRecurringEntry;

using Budget.Application.Commands.CreateExpense;
using Shared.Abstractions.Cqrs;

/// <summary>Records one entry of a recurring expense as an expense. What is left out comes from the recurring expense.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="RecurringExpenseId">The recurring expense.</param>
/// <param name="DueOn">The scheduled date; it can be in the future.</param>
/// <param name="ClientRequestId">Idempotency key of the submission.</param>
/// <param name="AccountId">Another envelope for this time, one that the same people see.</param>
/// <param name="Amount">Another amount.</param>
/// <param name="OccurredOn">Another purchase date than <paramref name="DueOn"/>.</param>
/// <param name="Category">Another category.</param>
/// <param name="FundingSource">Another way of paying. With it, or with a payer or participants, all three are taken from here.</param>
/// <param name="PaidByPersonId">Another payer.</param>
/// <param name="ParticipantIds">Other participants.</param>
/// <param name="Description">Another note; an empty one leaves it out.</param>
/// <param name="Merchant">Another merchant; an empty one leaves it out.</param>
public sealed record ConfirmRecurringEntryCommand(
    string AuthSubject,
    Guid RecurringExpenseId,
    DateOnly DueOn,
    Guid ClientRequestId,
    Guid? AccountId = null,
    string? Amount = null,
    DateOnly? OccurredOn = null,
    string? Category = null,
    string? FundingSource = null,
    Guid? PaidByPersonId = null,
    IReadOnlyList<Guid>? ParticipantIds = null,
    string? Description = null,
    string? Merchant = null) : ICommand<ExpenseMutationResult>;
