namespace DietPlanner.Application.Commands.OverrideMealEntry;

using DietPlanner.Application.Households;
using DietPlanner.Application.Nutrition;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

internal sealed class OverrideMealEntryCommandHandler : ICommandHandler<OverrideMealEntryCommand>
{
    private readonly IMealEntryRepository _repository;
    private readonly IRecipeRepository _recipeRepository;
    private readonly IProductRepository _productRepository;
    private readonly IMealNutritionService _nutrition;
    private readonly IUnitOfWork _unitOfWork;
    private readonly HouseholdRosterProvider _households;

    public OverrideMealEntryCommandHandler(
        IMealEntryRepository repository,
        IRecipeRepository recipeRepository,
        IProductRepository productRepository,
        IMealNutritionService nutrition,
        IUnitOfWork unitOfWork,
        HouseholdRosterProvider households)
    {
        _repository = repository;
        _recipeRepository = recipeRepository;
        _productRepository = productRepository;
        _nutrition = nutrition;
        _unitOfWork = unitOfWork;
        _households = households;
    }

    public async Task HandleAsync(OverrideMealEntryCommand command, CancellationToken ct = default)
    {
        var entry = await _repository.GetByIdAsync(MealEntryId.From(command.Id), ct)
            ?? throw new NotFoundException("MealEntry", command.Id);

        HouseholdRoster roster = await _households.GetAsync(command.PersonId, command.AuthSubject, ct);
        roster.Demand(entry.PersonId, roster.CanLogFor(entry.PersonId), "MealEntry", command.Id);
        LibraryAccess library = await _households.GetLibraryAccessAsync(command.AuthSubject, ct);

        RecipeId? actualRecipeId = null;
        if (command.ActualRecipeId is { } rawRecipeId)
        {
            actualRecipeId = RecipeId.From(rawRecipeId);
            library.DemandReadable(await _recipeRepository.GetByIdAsync(actualRecipeId, ct), rawRecipeId);
        }

        var productInputs = await EatenProductReader.ReadAsync(
            _productRepository, library, command.ActualProducts, entry.ActualProducts, ct);

        entry.ApplyOverride(actualRecipeId, productInputs);
        await _nutrition.KeepEatenFiguresAsync([entry], ct);
        _repository.Update(entry);
        await _unitOfWork.CommitAsync(ct);
    }
}
