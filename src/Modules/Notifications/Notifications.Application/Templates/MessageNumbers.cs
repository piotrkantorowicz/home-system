namespace Notifications.Application.Templates;

using System.Globalization;

/// <summary>Writes the numbers in a message the way its language does.</summary>
internal static class MessageNumbers
{
    /// <summary>A number with a decimal comma in Polish and a point in English, at most two decimals and no zeros at the end.</summary>
    /// <param name="value">The number.</param>
    /// <param name="locale">Language of the message; English unless it is <c>pl</c>, like the templates.</param>
    public static string Write(decimal value, string locale)
    {
        string text = value.ToString("0.##", CultureInfo.InvariantCulture);
        return locale == "pl" ? text.Replace('.', ',') : text;
    }
}
