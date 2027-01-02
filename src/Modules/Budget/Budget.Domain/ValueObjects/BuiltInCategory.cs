namespace Budget.Domain.ValueObjects;

/// <summary>A category every budget has without storing it.</summary>
/// <param name="Category">The built-in category.</param>
/// <param name="EnglishName">Its name in the English interface.</param>
/// <param name="PolishName">Its name in the Polish interface.</param>
/// <param name="Icon">Its icon until somebody changes it.</param>
/// <param name="Colour">Its colour until somebody changes it.</param>
public sealed record BuiltInCategory(ExpenseCategory Category, string EnglishName, string PolishName, string Icon, string Colour)
{
    /// <summary>The code expenses store.</summary>
    public ExpenseCategoryCode Code { get; } = ExpenseCategoryCode.From(Category);
}
