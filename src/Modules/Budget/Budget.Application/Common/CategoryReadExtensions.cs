namespace Budget.Application.Common;

using System.Linq.Expressions;
using Budget.Application.Persistence;
using Budget.Application.Queries.ListCategories;
using Budget.Domain.Aggregates;
using Budget.Domain.Exceptions;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>The one place a budget's stored categories are laid over the built-in ones.</summary>
internal static class CategoryReadExtensions
{
    public static readonly Expression<Func<BudgetCategory, CategoryDto>> ToDto = c => new CategoryDto(
        c.Code.Value, c.Name, c.Icon, c.Colour, c.IsArchived, c.Revision);

    public static CategoryDto ToCategoryDto(this BudgetCategory c) => new(
        c.Code.Value, c.Name, c.Icon, c.Colour, c.IsArchived, c.Revision);

    /// <summary>Every category of the budget, archived ones included.</summary>
    public static async Task<IReadOnlyList<CategoryDto>> ReadCategoriesAsync(this IBudgetReadDbContext db, BudgetId budgetId, CancellationToken ct)
        => Overlay(await db.BudgetCategories.AsNoTracking().Where(c => c.BudgetId == budgetId).Select(ToDto).ToListAsync(ct));

    /// <summary>The built-in categories with the household's changes, then the added ones. Codes sort by creation time.</summary>
    public static IReadOnlyList<CategoryDto> Overlay(IReadOnlyCollection<CategoryDto> stored)
    {
        var byCode = stored.ToDictionary(c => c.Code);
        return
        [
            .. BuiltInCategories.All.Select(b => byCode.Remove(b.Code.Value, out var changed)
                ? changed
                : new CategoryDto(b.Code.Value, null, b.Icon, b.Colour, IsArchived: false, Revision: 0)),
            .. byCode.Values.OrderBy(c => c.Code, StringComparer.Ordinal),
        ];
    }

    /// <summary>Refuses the lines of an expense when one of them cannot be used.</summary>
    public static void EnsureUsable(this IReadOnlyList<CategoryDto> categories, IEnumerable<ExpenseCategoryCode> codes)
    {
        foreach (var code in codes)
            categories.EnsureUsable(code);
    }

    /// <summary>
    /// Refuses a category that a new choice cannot use. Another household's code gets the same answer as one
    /// that does not exist. Call it after a retry was recognised, so archiving a category never breaks a retry.
    /// </summary>
    public static void EnsureUsable(this IReadOnlyList<CategoryDto> categories, ExpenseCategoryCode code)
    {
        var category = categories.FirstOrDefault(c => c.Code == code.Value)
            ?? throw new BudgetDomainException("Unknown category.");
        if (category.IsArchived)
            throw new BudgetDomainException("This category is archived. Choose another one.") { Code = BudgetErrorCodes.CategoryArchived };
    }

    /// <summary>
    /// Refuses names that another active category shows, ignoring case. A built-in category that was not renamed
    /// takes its name in both languages. Hold the household lock, so two requests cannot both pass.
    /// </summary>
    public static void EnsureNameIsFree(this IReadOnlyList<CategoryDto> categories, BudgetCategory changed)
    {
        var names = BuiltInCategories.ShownNames(changed.Code, changed.Name);
        var taken = categories
            .Where(c => !c.IsArchived && c.Code != changed.Code.Value)
            .SelectMany(c => BuiltInCategories.ShownNames(ExpenseCategoryCode.From(c.Code), c.Name));

        // Compared here and not in SQL, where ignoring case depends on the database's locale.
        if (taken.Intersect(names, StringComparer.OrdinalIgnoreCase).Any())
            throw new BudgetDomainException("Another category already has this name.") { Code = BudgetErrorCodes.DuplicateCategoryName };
    }
}
