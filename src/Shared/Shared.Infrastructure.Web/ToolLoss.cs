namespace Shared.Infrastructure.Web;

/// <summary>What a write tool will remove or overwrite, read from the saved data before it runs.</summary>
/// <param name="Kind"><see cref="Cleared"/>, <see cref="Deleted"/>, <see cref="Voided"/> or <see cref="Replaced"/>.</param>
/// <param name="Values">Field name, spelled like the tool's argument, to the value that is lost; empty when nothing is.</param>
public sealed record ToolLoss(string Kind, IReadOnlyDictionary<string, object> Values)
{
    /// <summary>Fields of a record that stays.</summary>
    public const string Cleared = "cleared";

    /// <summary>The record itself.</summary>
    public const string Deleted = "deleted";

    /// <summary>A record that stays in the history but no longer counts.</summary>
    public const string Voided = "voided";

    /// <summary>Saved values that the new ones overwrite.</summary>
    public const string Replaced = "replaced";
}
