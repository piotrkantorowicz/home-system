namespace Budget.Application.Commands.RecordRefund;

using Budget.Application.Common;
using Shared.Abstractions.Cqrs;

/// <summary>Records money that the merchant gave back for an expense.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="ExpenseId">The expense.</param>
/// <param name="ClientRequestId">Idempotency key of the submission.</param>
/// <param name="ExpectedRevision">The revision of the expense that the caller saw.</param>
/// <param name="Amount">Positive decimal string.</param>
/// <param name="ReceivedOn">When the money came back.</param>
/// <param name="Note">Optional note.</param>
/// <param name="Lines">Amounts per category; <see langword="null"/> divides the refund in proportion.</param>
public sealed record RecordRefundCommand(
    string AuthSubject, Guid ExpenseId, Guid ClientRequestId, int ExpectedRevision, string Amount, DateOnly ReceivedOn, string? Note,
    IReadOnlyList<ExpenseLineInput>? Lines) : ICommand<RefundMutationResult>;
