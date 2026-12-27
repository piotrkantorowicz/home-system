namespace DietPlanner.Application.Queries.GetRecipeImageSettings;

/// <summary>What this installation can do with recipe photos.</summary>
/// <param name="Enabled">Whether photo storage is switched on; when it is off, every upload fails with 503.</param>
public sealed record RecipeImageSettingsDto(bool Enabled);
