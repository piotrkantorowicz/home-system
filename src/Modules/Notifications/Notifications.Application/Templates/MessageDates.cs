namespace Notifications.Application.Templates;

using System.Globalization;

/// <summary>Writes the days in a message the way its language does.</summary>
internal static class MessageDates
{
    /// <summary>One day, or the first and the last one.</summary>
    /// <param name="first">The first day.</param>
    /// <param name="last">The last day; the same as <paramref name="first"/> for a single day.</param>
    /// <param name="locale">Language of the message; English unless it is <c>pl</c>, like the templates.</param>
    public static string Range(DateOnly first, DateOnly last, string locale)
    {
        string format = locale == "pl" ? "dd.MM.yyyy" : "d MMMM yyyy";
        string from = first.ToString(format, CultureInfo.InvariantCulture);
        return first == last ? from : $"{from} – {last.ToString(format, CultureInfo.InvariantCulture)}";
    }
}
