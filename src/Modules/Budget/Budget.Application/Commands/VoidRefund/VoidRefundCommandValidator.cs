namespace Budget.Application.Commands.VoidRefund;

using Budget.Domain.Aggregates;
using Shared.Abstractions.Cqrs;

/// <summary>Shape checks for <see cref="VoidRefundCommand"/>.</summary>
internal sealed class VoidRefundCommandValidator : ICommandValidator<VoidRefundCommand>
{
    /// <inheritdoc />
    public IEnumerable<ValidationError> Validate(VoidRefundCommand command)
    {
        if (command.ExpectedRevision < 1)
            yield return new ValidationError(nameof(command.ExpectedRevision), "The expected revision is required.");

        var reason = command.Reason?.Trim();
        if (string.IsNullOrEmpty(reason) || reason.Length > Expense.MaxReasonLength || reason.Any(char.IsControl))
            yield return new ValidationError(nameof(command.Reason), $"A reason of 1–{Expense.MaxReasonLength} characters is required.");
    }
}
