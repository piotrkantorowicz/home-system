namespace DietPlanner.Application.Commands;

using System.Data.Common;
using DietPlanner.Domain.Exceptions;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;

/// <summary>A library name already taken, keyed to the field so a form can show it there.</summary>
internal static class DuplicateName
{
    private const string UniqueViolation = "23505";

    public static DietPlannerDomainException Product(string name) => Of($"A product with the name '{name}' already exists.");

    public static DietPlannerDomainException Recipe(string name) => Of($"A recipe with the name '{name}' already exists.");

    /// <summary>Commits a product write, refusing a name a parallel request took after the check.</summary>
    public static Task CommitProductAsync(this IUnitOfWork unitOfWork, string name, CancellationToken ct)
        => unitOfWork.CommitNamedAsync("IX_products_created_by_user_id_name", () => Product(name), ct);

    /// <summary>Commits a recipe write, refusing a name a parallel request took after the check.</summary>
    public static Task CommitRecipeAsync(this IUnitOfWork unitOfWork, string name, CancellationToken ct)
        => unitOfWork.CommitNamedAsync("IX_recipes_created_by_user_id_name", () => Recipe(name), ct);

    private static async Task CommitNamedAsync(
        this IUnitOfWork unitOfWork, string nameIndex, Func<DietPlannerDomainException> duplicate, CancellationToken ct)
    {
        try
        {
            await unitOfWork.CommitAsync(ct);
        }
        // Npgsql copies the error fields into Data; the Application layer does not reference Npgsql.
        catch (DbUpdateException ex) when (ex.InnerException is DbException { SqlState: UniqueViolation } error
            && error.Data["ConstraintName"] as string == nameIndex)
        {
            throw duplicate();
        }
    }

    private static DietPlannerDomainException Of(string message)
        => new(message, new Dictionary<string, string[]> { ["Name"] = [message] });
}
