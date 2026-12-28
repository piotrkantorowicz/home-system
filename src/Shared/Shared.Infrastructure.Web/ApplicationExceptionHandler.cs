namespace Shared.Infrastructure.Web;

using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Maps the exceptions defined in <c>Shared.Abstractions</c> to <c>application/problem+json</c> responses in one
/// place: <see cref="CommandValidationException"/> → 400 (with an <c>errors</c> extension grouped by property),
/// <see cref="ForbiddenException"/> → 403, <see cref="NotFoundException"/> → 404, <see cref="ConflictException"/> → 409, <see cref="DomainException"/> → 422
/// (with an <c>errors</c> extension when it carries per-item reasons),
/// <see cref="OperationCanceledException"/> → 499 (empty body), <see cref="ServiceUnavailableException"/> → 503,
/// <see cref="BadHttpRequestException"/> → its own status (400/413, no detail),
/// anything else → 500 with no exception detail.
/// A domain, forbidden or not-found exception that carries a <c>Code</c> adds it as the <c>code</c> extension.
/// A not-found exception with a code and an id also adds the id, as <c>resourceId</c>.
/// A domain exception can carry values for the client's own text, each sent as an extension of its own.
/// Endpoints and handlers never build problem details themselves.
/// </summary>
/// <remarks>
/// Registered through <c>AddExceptionHandler&lt;ApplicationExceptionHandler&gt;()</c> and invoked by the framework's
/// exception handler middleware, which also owns logging: pass <see cref="ShouldSuppressDiagnostics"/> as the
/// <see cref="Microsoft.AspNetCore.Builder.ExceptionHandlerOptions.SuppressDiagnosticsCallback"/> so expected exceptions stay quiet and unhandled
/// ones are logged exactly once.
/// </remarks>
/// <param name="problemDetails">Writes the response body, adding the <c>traceId</c> and RFC 9457 defaults.</param>
public sealed class ApplicationExceptionHandler(IProblemDetailsService problemDetails) : IExceptionHandler
{
    /// <summary>Client Closed Request (nginx convention) — the client is gone, nobody reads a body.</summary>
    public const int ClientClosedRequestStatusCode = 499;

    /// <inheritdoc />
    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(httpContext);
        ArgumentNullException.ThrowIfNull(exception);

        if (exception is OperationCanceledException)
        {
            // The middleware already answers 499 when the request itself was aborted; this covers a cancellation
            // raised while the client is still connected (a linked token, an internal timeout) the same way.
            httpContext.Response.StatusCode = ClientClosedRequestStatusCode;
            return true;
        }

        var problem = Map(exception);
        if (exception is DomainException { Extensions: var values })
        {
            foreach (var (name, value) in values)
                problem.Extensions[name] = value;
        }

        if (CodeOf(exception) is { } code)
            problem.Extensions["code"] = code;
        if (exception is NotFoundException { Code: not null, ResourceId: { } resourceId })
            problem.Extensions["resourceId"] = resourceId;
        httpContext.Response.StatusCode = problem.Status ?? StatusCodes.Status500InternalServerError;

        // The status code is the contract. If no writer accepts the request's Accept header the body is skipped,
        // but the exception is still handled — falling through would turn a mapped 4xx into a rethrown 500.
        await problemDetails.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = httpContext,
            Exception = exception,
            ProblemDetails = problem,
        });

        return true;
    }

    /// <summary>
    /// Tells the exception handler middleware which exceptions to keep out of the log and the error metrics:
    /// every exception this handler maps to a 4xx/499 is an expected outcome, not a fault.
    /// </summary>
    /// <param name="context">The middleware's view of the handled exception.</param>
    /// <returns><see langword="true"/> to suppress diagnostics for an expected exception.</returns>
    public static bool ShouldSuppressDiagnostics(ExceptionHandlerSuppressDiagnosticsContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        return IsExpected(context.Exception);
    }

    private static bool IsExpected(Exception exception)
        => exception is CommandValidationException
            or ForbiddenException
            or NotFoundException
            or ConflictException
            or DomainException
            or BadHttpRequestException
            or OperationCanceledException;

    private static string? CodeOf(Exception exception)
        => exception switch
        {
            DomainException domain => domain.Code,
            ForbiddenException forbidden => forbidden.Code,
            NotFoundException notFound => notFound.Code,
            _ => null,
        };

    private static ProblemDetails Map(Exception exception)
        => exception switch
        {
            CommandValidationException validation => new ProblemDetails
            {
                Status = StatusCodes.Status400BadRequest,
                Title = "Validation failed",
                Extensions = { ["errors"] = GroupErrors(validation) },
            },
            ForbiddenException => new ProblemDetails
            {
                Status = StatusCodes.Status403Forbidden,
                Title = "Forbidden",
                Detail = exception.Message,
            },
            NotFoundException => new ProblemDetails
            {
                Status = StatusCodes.Status404NotFound,
                Title = "Not found",
                Detail = exception.Message,
            },
            ConflictException => new ProblemDetails
            {
                Status = StatusCodes.Status409Conflict,
                Title = "Conflict",
                Detail = exception.Message,
            },
            DomainException domain => WithErrors(
                new ProblemDetails
                {
                    Status = StatusCodes.Status422UnprocessableEntity,
                    Title = "Business rule violation",
                    Detail = exception.Message,
                },
                domain.Errors),
            ServiceUnavailableException => new ProblemDetails
            {
                Status = StatusCodes.Status503ServiceUnavailable,
                Title = "Service unavailable",
                Detail = exception.Message,
            },
            // Thrown by the framework for an unreadable request (Development rethrows it); the parser message stays out.
            BadHttpRequestException badRequest => new ProblemDetails
            {
                Status = badRequest.StatusCode,
                Title = "Bad request",
            },
            _ => new ProblemDetails
            {
                Status = StatusCodes.Status500InternalServerError,
                Title = "Internal server error",
            },
        };

    private static ProblemDetails WithErrors(ProblemDetails problem, IReadOnlyDictionary<string, string[]> errors)
    {
        if (errors.Count > 0)
            problem.Extensions["errors"] = errors;
        return problem;
    }

    /// <summary>Same shape as <c>ValidationProblemDetails.Errors</c>: property name → messages.</summary>
    private static Dictionary<string, string[]> GroupErrors(CommandValidationException exception)
        => exception.Errors
            .GroupBy(e => e.PropertyName)
            .ToDictionary(g => g.Key, g => g.Select(e => e.ErrorMessage).ToArray());
}
