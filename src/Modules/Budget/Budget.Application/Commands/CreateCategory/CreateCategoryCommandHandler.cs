namespace Budget.Application.Commands.CreateCategory;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Application.Queries.ListCategories;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.Exceptions;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class CreateCategoryCommandHandler(
    CategoryMutationSupport support,
    IBudgetCategoryRepository categories,
    IBudgetUnitOfWork unitOfWork,
    IBudgetReadDbContext db) : ICommandHandler<CreateCategoryCommand, CategoryDto>
{
    public async Task<CategoryDto> HandleAsync(CreateCategoryCommand command, CancellationToken ct = default)
    {
        var budgetId = await support.LockBudgetAsync(command.AuthSubject, ct);
        var existing = await db.ReadCategoriesAsync(budgetId, ct);

        var category = BudgetCategory.Create(BudgetCategoryId.New(), budgetId, command.Name, command.Icon, command.Colour);
        existing.EnsureNameIsFree(category);
        if (existing.Count - BuiltInCategories.All.Count >= BudgetCategory.MaxOwnPerBudget)
        {
            throw new BudgetDomainException($"A budget can have at most {BudgetCategory.MaxOwnPerBudget} categories of its own.")
            {
                Code = BudgetErrorCodes.TooManyCategories,
                Extensions = new Dictionary<string, object> { ["maxCategories"] = BudgetCategory.MaxOwnPerBudget },
            };
        }

        await categories.AddAsync(category, ct);
        await unitOfWork.CommitAsync(ct);
        return category.ToCategoryDto();
    }
}
