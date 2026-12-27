namespace Shared.Abstractions.Core.Domain;

/// <summary>
/// The resource a command or query addressed does not exist (or is not visible to the caller).
/// Thrown from application handlers; the API boundary maps it to HTTP 404.
/// </summary>
public sealed class NotFoundException : Exception
{
    /// <summary>Creates the exception with the standard "&lt;entity&gt; with id '&lt;id&gt;' was not found." message.</summary>
    /// <param name="entityName">The business name of the missing resource, e.g. <c>"Product"</c>.</param>
    /// <param name="id">The identifier that was looked up.</param>
    public NotFoundException(string entityName, object id)
        : base($"{entityName} with id '{id}' was not found.")
        => ResourceId = id as Guid?;

    /// <summary>Creates the exception with a custom message for lookups that are not by id.</summary>
    /// <param name="message">What was looked up and not found, phrased for the end user.</param>
    public NotFoundException(string message)
        : base(message) { }

    /// <summary>Stable, machine-readable reason a client can translate; returned as <c>code</c> when set.</summary>
    public string? Code { get; init; }

    /// <summary>
    /// The id that was looked up, when it is a plain <see cref="Guid"/>; returned as <c>resourceId</c> next to a
    /// <see cref="Code"/>, so a client can tell which of several it sent.
    /// </summary>
    public Guid? ResourceId { get; }
}
