namespace Budget.Application.Common;

using Budget.Application.Persistence;
using Budget.Application.Queries.ListCategories;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>Steps shared by every change of a category: lock the budget, load or start its row, change it, save it.</summary>
internal sealed class CategoryMutationSupport(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IBudgetCategoryRepository categories,
    IBudgetUnitOfWork unitOfWork,
    IBudgetReadDbContext db)
{
    /// <summary>
    /// Resolves the caller, an owner or adult, and the budget, and locks it until the transaction ends. The lock also
    /// keeps two first changes of one built-in category from both inserting its row.
    /// </summary>
    public async Task<BudgetId> LockBudgetAsync(string authSubject, CancellationToken ct)
    {
        var caller = await access.RequireAdultAsync(authSubject, ct);
        await budgets.LockHouseholdAsync(caller.HouseholdId, ct);
        var budget = await budgets.GetByHouseholdAsync(caller.HouseholdId, ct)
            ?? throw new NotFoundException("Budget", caller.HouseholdId);
        return budget.Id;
    }

    /// <summary>Applies <paramref name="change"/> to one category and saves it, unless it changed nothing.</summary>
    /// <param name="authSubject">Auth subject of the caller.</param>
    /// <param name="code">The sent code; one this budget does not have is not-found.</param>
    /// <param name="change">The change, which checks the expected revision.</param>
    /// <param name="ct">Cancellation token.</param>
    public async Task<CategoryDto> ChangeAsync(string authSubject, string code, Action<BudgetCategory> change, CancellationToken ct)
    {
        var budgetId = await LockBudgetAsync(authSubject, ct);
        if (!ExpenseCategoryCode.TryParse(code, out var parsed))
            throw new NotFoundException("Category", code);

        var stored = await categories.GetAsync(budgetId, parsed, ct);
        var category = stored
            ?? (BuiltInCategories.Find(parsed) is { } builtIn ? BudgetCategory.ForBuiltIn(BudgetCategoryId.New(), budgetId, builtIn) : null)
            ?? throw new NotFoundException("Category", code);

        var before = category.Revision;
        change(category);
        if (category.Revision == before)
            return category.ToCategoryDto();

        // An archived category shows no name to choose, so its name is checked when it is restored.
        if (!category.IsArchived)
            (await db.ReadCategoriesAsync(budgetId, ct)).EnsureNameIsFree(category);
        if (stored is null)
            await categories.AddAsync(category, ct);
        await unitOfWork.CommitOrThrowConflictAsync(ct);

        return category.ToCategoryDto();
    }
}
