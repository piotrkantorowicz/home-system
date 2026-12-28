namespace Shared.Abstractions.Core.Domain;

/// <summary>
/// Base exception for a violated business rule. Modules derive their own subtype (e.g.
/// <c>HouseholdDomainException</c>) and throw it from aggregates and domain services. The message
/// carries business language only — no stack traces or storage detail — because the API boundary
/// maps it to HTTP 422 and returns the message to the client.
/// </summary>
public class DomainException : Exception
{
    private static readonly HashSet<string> ReservedNames = new(
        ["type", "title", "status", "detail", "instance", "errors", "code", "traceId"],
        StringComparer.OrdinalIgnoreCase);

    /// <summary>Creates the exception with the business-facing reason the rule was violated.</summary>
    /// <param name="message">The rule that was violated, phrased for the end user.</param>
    public DomainException(string message) : base(message) { }

    /// <summary>Creates the exception for a batch whose items broke rules, one entry per failing item.</summary>
    /// <param name="message">The overall reason, phrased for the end user.</param>
    /// <param name="errors">Failing item key (e.g. an id the client sent) → reasons; returned as <c>errors</c>.</param>
    public DomainException(string message, IReadOnlyDictionary<string, string[]> errors) : base(message)
        => Errors = errors;

    /// <summary>Stable, machine-readable reason a client can translate; returned as <c>code</c> when set.</summary>
    public string? Code { get; init; }

    /// <summary>Values a client writes into its own text (a count, a limit); each is returned under its own name.</summary>
    /// <exception cref="ArgumentException">A name is one the problem body uses itself, in any casing.</exception>
    public IReadOnlyDictionary<string, object> Extensions
    {
        get;
        init
        {
            if (value.Keys.FirstOrDefault(ReservedNames.Contains) is { } taken)
                throw new ArgumentException($"'{taken}' is a member of the problem body and cannot be an extension.", nameof(value));
            field = value;
        }
    } = new Dictionary<string, object>();

    /// <summary>Per-item reasons, same shape as validation <c>errors</c>; empty for a single-rule violation.</summary>
    public IReadOnlyDictionary<string, string[]> Errors { get; } = new Dictionary<string, string[]>();
}
