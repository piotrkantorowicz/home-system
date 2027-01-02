namespace Budget.Application.Commands.VoidRefund;

using Budget.Application.Commands.RecordRefund;
using Shared.Abstractions.Cqrs;

/// <summary>Voids a refund. Repeating it changes nothing.</summary>
/// <param name="AuthSubject">Caller's auth subject.</param>
/// <param name="ExpenseId">The expense.</param>
/// <param name="RefundId">Its refund.</param>
/// <param name="ExpectedRevision">The revision of the refund that the caller saw.</param>
/// <param name="Reason">Why, 1–200 characters.</param>
public sealed record VoidRefundCommand(string AuthSubject, Guid ExpenseId, Guid RefundId, int ExpectedRevision, string Reason)
    : ICommand<RefundMutationResult>;
