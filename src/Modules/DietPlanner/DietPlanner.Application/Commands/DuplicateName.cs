namespace DietPlanner.Application.Commands;

using DietPlanner.Domain.Exceptions;

/// <summary>A library name already taken, keyed to the field so a form can show it there.</summary>
internal static class DuplicateName
{
    public static DietPlannerDomainException Product(string name) => Of($"A product with the name '{name}' already exists.");

    public static DietPlannerDomainException Recipe(string name) => Of($"A recipe with the name '{name}' already exists.");

    private static DietPlannerDomainException Of(string message)
        => new(message, new Dictionary<string, string[]> { ["Name"] = [message] });
}
