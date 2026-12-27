namespace Shared.Infrastructure.Cqrs.Telemetry;

using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Names how a dispatch ended, for spans, metrics and logs alike. Rejections the API answers with 4xx,
/// and client aborts, are expected; only <see cref="Error"/> is a fault.
/// </summary>
internal static class CqrsOutcome
{
    public const string Error = "error";

    public static string Of(Exception? failure)
        => failure switch
        {
            null => "success",
            CommandValidationException => "validation_error",
            NotFoundException => "not_found",
            ForbiddenException => "forbidden",
            ConflictException => "conflict",
            DomainException => "rejected",
            OperationCanceledException => "cancelled",
            _ => Error,
        };
}
