namespace Budget.Domain.ValueObjects;

/// <summary>
/// The icons and colours a category can have. These are names, not values: the interface maps each one to an icon
/// and to a colour that is readable in every theme. Stored rows use them, so a name is never removed.
/// </summary>
public static class CategoryAppearance
{
    /// <summary>Maximum length of an icon or colour name.</summary>
    public const int MaxLength = 32;

    /// <summary>Every icon name.</summary>
    public static IReadOnlyList<string> Icons { get; } =
    [
        "shopping-cart", "home", "zap", "car", "heart-pulse", "sun", "graduation-cap", "receipt",
        "utensils", "coffee", "shirt", "baby", "paw-print", "gift", "plane", "bus", "fuel", "wrench",
        "sofa", "smartphone", "tv", "music", "book", "dumbbell", "scissors", "pill", "piggy-bank",
        "briefcase", "leaf", "shield",
    ];

    /// <summary>Every colour name.</summary>
    public static IReadOnlyList<string> Colours { get; } =
        ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "brown", "grey"];
}
