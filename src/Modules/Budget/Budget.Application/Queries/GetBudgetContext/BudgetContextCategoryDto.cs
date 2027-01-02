namespace Budget.Application.Queries.GetBudgetContext;

/// <summary>A category a new expense can use.</summary>
/// <param name="Code">Use as <c>category</c>.</param>
/// <param name="Name">The household's name for it, or the English name of a built-in category that was not renamed.</param>
public sealed record BudgetContextCategoryDto(string Code, string Name);
