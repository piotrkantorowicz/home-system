namespace Budget.Application.Commands.RecordRefund;

using Budget.Application.Common;
using Budget.Domain.Aggregates;
using Budget.Domain.Entities;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

/// <summary>Shape checks for <see cref="RecordRefundCommand"/>.</summary>
internal sealed class RecordRefundCommandValidator : ICommandValidator<RecordRefundCommand>
{
    /// <inheritdoc />
    public IEnumerable<ValidationError> Validate(RecordRefundCommand command)
    {
        if (command.ClientRequestId == Guid.Empty)
            yield return new ValidationError(nameof(command.ClientRequestId), "A client request ID is required.");
        if (command.ExpectedRevision < 1)
            yield return new ValidationError(nameof(command.ExpectedRevision), "The expected revision is required.");
        if (!Money.TryParsePositive(command.Amount, out _))
            yield return new ValidationError(nameof(command.Amount), "Amount must be a positive number with at most two decimals, up to 9999999999.99.");
        if (Income.Collapse(command.Note) is { } note && (note.Length > Refund.MaxNoteLength || note.Any(char.IsControl)))
            yield return new ValidationError(nameof(command.Note), $"A note is at most {Refund.MaxNoteLength} characters without control characters.");
        if (command.Lines is not null)
        {
            foreach (var error in CategoryInput.Validate(category: null, command.Lines))
                yield return error;
        }
    }
}
