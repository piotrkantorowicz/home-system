namespace DietPlanner.Application.Queries.GetRecipeImageSettings;

using Shared.Abstractions.Cqrs;

/// <summary>Reads what this installation can do with recipe photos.</summary>
public sealed record GetRecipeImageSettingsQuery : IQuery<RecipeImageSettingsDto>;
