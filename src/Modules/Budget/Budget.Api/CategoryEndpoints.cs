namespace Budget.Api;

using System.Security.Claims;
using Budget.Application.Commands.ArchiveCategory;
using Budget.Application.Commands.CreateCategory;
using Budget.Application.Commands.RestoreCategory;
using Budget.Application.Commands.UpdateCategory;
using Budget.Application.Queries.ListCategories;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

internal static class CategoryEndpoints
{
    internal static IEndpointRouteBuilder MapCategoryEndpointsGroup(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/budget/categories")
            .RequireAuthorization()
            .WithTags("Budget");

        group.MapGet("/", List)
            .WithName("ListBudgetCategories")
            .WithSummary("All categories of the budget, archived ones included; a built-in one without a name uses its translated name");
        group.MapPost("/", Create)
            .WithName("CreateBudgetCategory")
            .WithSummary("Add a category (Owner/Adult only); the name must differ from every active category");
        group.MapPut("/{code}", Update)
            .WithName("UpdateBudgetCategory")
            .WithSummary("Rename a category or change its icon or colour (Owner/Adult only)");
        group.MapPost("/{code}/archive", Archive)
            .WithName("ArchiveBudgetCategory")
            .WithSummary("Hide a category from new choices (Owner/Adult only); expenses keep it, and Other cannot be archived");
        group.MapPost("/{code}/restore", Restore)
            .WithName("RestoreBudgetCategory")
            .WithSummary("Make an archived category available again (Owner/Adult only)");

        return app;
    }

    private static async Task<Ok<IReadOnlyList<CategoryDto>>> List(ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<ListCategoriesQuery, IReadOnlyList<CategoryDto>>(
            new ListCategoriesQuery(BudgetEndpoints.Sub(user)), ct));

    private static async Task<Created<CategoryDto>> Create(
        CreateCategoryRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Created((string?)null, await dispatcher.SendAsync<CreateCategoryCommand, CategoryDto>(
            new CreateCategoryCommand(BudgetEndpoints.Sub(user), request.Name, request.Icon, request.Colour), ct));

    private static async Task<Ok<CategoryDto>> Update(
        string code, UpdateCategoryRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<UpdateCategoryCommand, CategoryDto>(
            new UpdateCategoryCommand(BudgetEndpoints.Sub(user), code, request.ExpectedRevision, request.Name, request.Icon, request.Colour), ct));

    private static async Task<Ok<CategoryDto>> Archive(
        string code, CategoryRevisionRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<ArchiveCategoryCommand, CategoryDto>(
            new ArchiveCategoryCommand(BudgetEndpoints.Sub(user), code, request.ExpectedRevision), ct));

    private static async Task<Ok<CategoryDto>> Restore(
        string code, CategoryRevisionRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<RestoreCategoryCommand, CategoryDto>(
            new RestoreCategoryCommand(BudgetEndpoints.Sub(user), code, request.ExpectedRevision), ct));
}
