namespace DietPlanner.Application.Queries.GetRecipeImageSettings;

using DietPlanner.Application.Storage;
using Shared.Abstractions.Cqrs;

internal sealed class GetRecipeImageSettingsQueryHandler(IImageObjectStorage storage)
    : IQueryHandler<GetRecipeImageSettingsQuery, RecipeImageSettingsDto>
{
    public Task<RecipeImageSettingsDto> HandleAsync(GetRecipeImageSettingsQuery query, CancellationToken ct = default)
        => Task.FromResult(new RecipeImageSettingsDto(storage.IsEnabled));
}
