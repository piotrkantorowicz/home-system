namespace Budget.Domain.ValueObjects;

/// <summary>
/// The built-in categories in the order of <see cref="ExpenseCategory"/>. The names repeat the interface's texts,
/// because the server must know which names are taken; a UI test compares the two.
/// </summary>
public static class BuiltInCategories
{
    /// <summary>Every built-in category.</summary>
    public static IReadOnlyList<BuiltInCategory> All { get; } =
    [
        new(ExpenseCategory.Groceries, "Groceries", "Zakupy spożywcze", "shopping-cart", "green"),
        new(ExpenseCategory.Housing, "Housing", "Mieszkanie", "home", "brown"),
        new(ExpenseCategory.Utilities, "Utilities", "Media", "zap", "yellow"),
        new(ExpenseCategory.Transport, "Transport", "Transport", "car", "blue"),
        new(ExpenseCategory.Health, "Health", "Zdrowie", "heart-pulse", "red"),
        new(ExpenseCategory.Leisure, "Leisure", "Rozrywka", "sun", "orange"),
        new(ExpenseCategory.Education, "Education", "Edukacja", "graduation-cap", "purple"),
        new(ExpenseCategory.Other, "Other", "Inne", "receipt", "grey"),
    ];

    /// <summary>The built-in category with this code, or <see langword="null"/> for an added one.</summary>
    /// <param name="code">The category code.</param>
    public static BuiltInCategory? Find(ExpenseCategoryCode code) => All.FirstOrDefault(c => c.Code.Value == code.Value);

    /// <summary>The names people see for a category: its own one, or the built-in one in both languages.</summary>
    /// <param name="code">The category code.</param>
    /// <param name="name">The name the household gave it, if any.</param>
    public static IReadOnlyList<string> ShownNames(ExpenseCategoryCode code, string? name)
    {
        if (name is not null)
            return [name];

        return Find(code) is { } builtIn ? [builtIn.EnglishName, builtIn.PolishName] : [];
    }
}
