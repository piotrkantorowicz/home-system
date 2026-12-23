namespace DietPlanner.Application.Households;

using DietPlanner.Domain.Exceptions;

/// <summary>
/// The refusal to delete a library item that is still used. It names only what the caller may see;
/// the rest is a bare number.
/// </summary>
internal static class InUse
{
    private const int Listed = 10;

    /// <summary>Builds the 422 that lists where the item is still used.</summary>
    /// <param name="message">What blocks the delete, without the list.</param>
    /// <param name="key">Key of the visible uses in <c>errors</c>.</param>
    /// <param name="visible">Uses the caller may see.</param>
    /// <param name="hidden">How many further uses the caller may not see.</param>
    public static DietPlannerDomainException Refusal(string message, string key, IReadOnlyList<string> visible, int hidden)
    {
        string[] listed = [.. visible.Take(Listed)];
        int more = visible.Count - listed.Length + hidden;
        var errors = new Dictionary<string, string[]>();
        var parts = new List<string>();
        if (listed.Length > 0)
        {
            errors[key] = listed;
            parts.Add(string.Join(", ", listed));
        }

        if (more > 0)
        {
            string count = more.ToString(System.Globalization.CultureInfo.InvariantCulture);
            errors["more"] = [count];
            parts.Add($"other uses: {count}");
        }

        return new DietPlannerDomainException($"{message} ({string.Join("; ", parts)}).", errors);
    }
}
