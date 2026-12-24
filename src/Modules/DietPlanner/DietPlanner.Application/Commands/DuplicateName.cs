namespace DietPlanner.Application.Commands;

using System.Data.Common;
using DietPlanner.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;

/// <summary>A library name already taken, keyed to the field so a form can show it there.</summary>
internal static class DuplicateName
{
    private const string UniqueViolation = "23505";
    private const string ProductIndex = "IX_products_created_by_user_id_name";
    private const string RecipeIndex = "IX_recipes_created_by_user_id_name";

    public static DietPlannerDomainException Product(string name) => Of($"A product with the name '{name}' already exists.");

    public static DietPlannerDomainException Recipe(string name) => Of($"A recipe with the name '{name}' already exists.");

    /// <summary>Commits a product write, refusing a name a parallel request took after the check.</summary>
    public static Task CommitProductAsync(this IUnitOfWork unitOfWork, string name, CancellationToken ct)
        => unitOfWork.CommitNamedAsync(index => index == ProductIndex ? Product(name) : null, ct);

    /// <summary>Commits a recipe write, refusing a name a parallel request took after the check.</summary>
    public static Task CommitRecipeAsync(this IUnitOfWork unitOfWork, string name, CancellationToken ct)
        => unitOfWork.CommitNamedAsync(index => index == RecipeIndex ? Recipe(name) : null, ct);

    /// <summary>Commits an import, which adds many names at once, so the refusal cannot say which one was taken.</summary>
    public static Task CommitImportAsync(this IUnitOfWork unitOfWork, CancellationToken ct)
        => unitOfWork.CommitNamedAsync(
            index => index is ProductIndex or RecipeIndex
                ? new DietPlannerDomainException(
                    "A product or recipe in this plan was added while it was being imported. Run the import again.")
                : null,
            ct);

    private static async Task CommitNamedAsync(
        this IUnitOfWork unitOfWork, Func<string?, DietPlannerDomainException?> refusal, CancellationToken ct)
    {
        try
        {
            await unitOfWork.CommitAsync(ct);
        }
        // Npgsql copies the error fields into Data; the Application layer does not reference Npgsql.
        catch (DbUpdateException ex) when (ex.InnerException is DbException { SqlState: UniqueViolation } error
            && refusal(error.Data["ConstraintName"] as string) is { } duplicate)
        {
            throw duplicate;
        }
    }

    private static DietPlannerDomainException Of(string message)
        => new(message, new Dictionary<string, string[]> { ["Name"] = [message] });
}
