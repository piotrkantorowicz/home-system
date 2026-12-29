namespace DietPlanner.UnitTests.Application.Commands;

#pragma warning disable IDE0005 // REASON: InternalsVisibleTo prevents Roslyn from resolving internal test types.
using DietPlanner.Application.Commands.OverrideMealEntry;
using DietPlanner.Application.Nutrition;
#pragma warning restore IDE0005
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>Unit tests for <c>OverrideMealEntryCommandHandler</c>: storage, unit of work and bus boundaries are substituted with NSubstitute.</summary>
public sealed class OverrideMealEntryCommandHandlerTests
{
    private readonly IMealEntryRepository _repository = Substitute.For<IMealEntryRepository>();
    private readonly IRecipeRepository _recipeRepository = Substitute.For<IRecipeRepository>();
    private readonly IProductRepository _productRepository = Substitute.For<IProductRepository>();
    private readonly IMealNutritionService _nutrition = Substitute.For<IMealNutritionService>();
    private readonly IUnitOfWork _unitOfWork = Substitute.For<IUnitOfWork>();
    private readonly OverrideMealEntryCommandHandler _sut;

    /// <summary>Builds the system under test with substituted collaborators.</summary>
    public OverrideMealEntryCommandHandlerTests()
        => _sut = new OverrideMealEntryCommandHandler(
            _repository, _recipeRepository, _productRepository, _nutrition, _unitOfWork, TestHouseholds.Solo());

    private static MealEntry NewEntry(Guid personId = default)
        => MealEntry.Create(MealEntryId.New(), personId == Guid.Empty ? Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb") : personId, new DateOnly(2026, 1, 1),
            MealSlotId.New(), RecipeId.New(), 1m, null, null, null, TestClock.UtcNow);

    /// <summary>With recipe only: <c>HandleAsync</c> overrides entry and commits.</summary>
    [Fact]
    public async Task HandleAsync_WithRecipeOnly_OverridesEntryAndCommits()
    {
        var entry = NewEntry();
        var recipeIdGuid = Guid.NewGuid();
        var recipeId = RecipeId.From(recipeIdGuid);
        var recipe = Recipe.Create(recipeId, "Pizza", null, null, 1, null, "user-1", TestClock.UtcNow);

        _repository.GetByIdAsync(entry.Id, Arg.Any<CancellationToken>()).Returns(entry);
        _recipeRepository.GetByIdAsync(recipeId, Arg.Any<CancellationToken>()).Returns(recipe);

        var command = new OverrideMealEntryCommand(entry.Id.Value, Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), recipeIdGuid, [], AuthSubject: "user-1");
        await _sut.HandleAsync(command, TestContext.Current.CancellationToken);

        entry.Status.ShouldBe(MealEntryStatus.Modified);
        entry.ActualRecipeId.ShouldBe(recipeId);
        await _unitOfWork.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>With products only: <c>HandleAsync</c> overrides entry and commits.</summary>
    [Fact]
    public async Task HandleAsync_WithProductsOnly_OverridesEntryAndCommits()
    {
        var entry = NewEntry();
        var productIdGuid = Guid.NewGuid();
        var productId = ProductId.From(productIdGuid);
        var product = Product.Create(
            productId, "Chocolate Bar",
            new NutritionPer100g(500m, 5m, 60m, 30m, 2m),
            "g", null, null, "user-1", TestClock.UtcNow);

        _repository.GetByIdAsync(entry.Id, Arg.Any<CancellationToken>()).Returns(entry);
        _productRepository.GetByIdsAsync(
                Arg.Is<IReadOnlyCollection<ProductId>>(c => c.Contains(productId)),
                Arg.Any<CancellationToken>())
            .Returns([product]);

        var command = new OverrideMealEntryCommand(
            Id: entry.Id.Value,
            PersonId: Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"),
            ActualRecipeId: null,
            ActualProducts: [new ActualProductInput(productIdGuid, 50m, "g")], AuthSubject: "user-1");
        await _sut.HandleAsync(command, TestContext.Current.CancellationToken);

        entry.Status.ShouldBe(MealEntryStatus.Modified);
        entry.ActualProducts.Count.ShouldBe(1);
        await _unitOfWork.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When recipe belongs to other user: <c>HandleAsync</c> throws not found exception.</summary>
    [Fact]
    public async Task HandleAsync_WhenRecipeBelongsToOtherUser_ThrowsNotFoundException()
    {
        var entry = NewEntry();
        var recipeIdGuid = Guid.NewGuid();
        var recipeId = RecipeId.From(recipeIdGuid);
        var foreignRecipe = Recipe.Create(recipeId, "Foreign", null, null, 1, null, "other-user", TestClock.UtcNow);

        _repository.GetByIdAsync(entry.Id, Arg.Any<CancellationToken>()).Returns(entry);
        _recipeRepository.GetByIdAsync(recipeId, Arg.Any<CancellationToken>()).Returns(foreignRecipe);

        var command = new OverrideMealEntryCommand(entry.Id.Value, Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), recipeIdGuid, [], AuthSubject: "user-1");

        await Should.ThrowAsync<NotFoundException>(() =>
            _sut.HandleAsync(command, TestContext.Current.CancellationToken));
    }

    /// <summary>A replacement recipe that is already on the entry may stay after its author made it private.</summary>
    [Fact]
    public async Task HandleAsync_WhenRecordedRecipeWentPrivate_KeepsItAndChangesTheRest()
    {
        var (entry, recipeId) = EntryWithRecordedRecipe();
        var product = Product.Create(
            ProductId.New(), "Bread", new NutritionPer100g(250m, 8m, 50m, 2m, 3m), "g", null, null, "user-1", TestClock.UtcNow);
        _recipeRepository.GetByIdAsync(recipeId, Arg.Any<CancellationToken>()).Returns(
            Recipe.Create(recipeId, "Secret", null, null, 1, null, "other-user", TestClock.UtcNow, Visibility.Private));
        _productRepository.GetByIdsAsync(Arg.Any<IReadOnlyCollection<ProductId>>(), Arg.Any<CancellationToken>()).Returns([product]);

        await _sut.HandleAsync(
            new OverrideMealEntryCommand(entry.Id.Value, entry.PersonId, recipeId.Value, [new ActualProductInput(product.Id.Value, 50m, "g")], "user-1"),
            TestContext.Current.CancellationToken);

        entry.ActualRecipeId.ShouldBe(recipeId);
        entry.ActualProducts.ShouldHaveSingleItem().ProductId.ShouldBe(product.Id);
        await _unitOfWork.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>A recorded recipe that was deleted is refused, like a deleted product.</summary>
    [Fact]
    public async Task HandleAsync_WhenRecordedRecipeWasDeleted_ThrowsNotFoundException()
    {
        var (entry, recipeId) = EntryWithRecordedRecipe();
        _recipeRepository.GetByIdAsync(recipeId, Arg.Any<CancellationToken>()).Returns((Recipe?)null);

        await Should.ThrowAsync<NotFoundException>(() => _sut.HandleAsync(
            new OverrideMealEntryCommand(entry.Id.Value, entry.PersonId, recipeId.Value, [], "user-1"), TestContext.Current.CancellationToken));
    }

    /// <summary>The recipe on the entry opens no door to another one that the caller cannot see.</summary>
    [Fact]
    public async Task HandleAsync_WhenAnotherHiddenRecipeReplacesTheRecordedOne_ThrowsNotFoundException()
    {
        var (entry, recorded) = EntryWithRecordedRecipe();
        var hidden = RecipeId.New();
        _recipeRepository.GetByIdAsync(hidden, Arg.Any<CancellationToken>()).Returns(
            Recipe.Create(hidden, "Secret", null, null, 1, null, "other-user", TestClock.UtcNow, Visibility.Private));

        await Should.ThrowAsync<NotFoundException>(() => _sut.HandleAsync(
            new OverrideMealEntryCommand(entry.Id.Value, entry.PersonId, hidden.Value, [], "user-1"), TestContext.Current.CancellationToken));

        entry.ActualRecipeId.ShouldBe(recorded);
    }

    private (MealEntry Entry, RecipeId RecipeId) EntryWithRecordedRecipe()
    {
        var entry = NewEntry();
        var recipeId = RecipeId.New();
        entry.ApplyOverride(recipeId, []);
        _repository.GetByIdAsync(entry.Id, Arg.Any<CancellationToken>()).Returns(entry);
        return (entry, recipeId);
    }

    /// <summary>When product belongs to other user: <c>HandleAsync</c> throws not found exception.</summary>
    [Fact]
    public async Task HandleAsync_WhenProductBelongsToOtherUser_ThrowsNotFoundException()
    {
        var entry = NewEntry();
        var productIdGuid = Guid.NewGuid();
        var productId = ProductId.From(productIdGuid);
        var foreignProduct = Product.Create(
            productId, "Foreign Product",
            new NutritionPer100g(100m, 5m, 10m, 2m, 1m),
            "g", null, null, "other-user", TestClock.UtcNow);

        _repository.GetByIdAsync(entry.Id, Arg.Any<CancellationToken>()).Returns(entry);
        _productRepository.GetByIdsAsync(
                Arg.Any<IReadOnlyCollection<ProductId>>(),
                Arg.Any<CancellationToken>())
            .Returns([foreignProduct]);

        var command = new OverrideMealEntryCommand(entry.Id.Value, Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), null,
            [new ActualProductInput(productIdGuid, 50m, "g")], AuthSubject: "user-1");

        await Should.ThrowAsync<NotFoundException>(() =>
            _sut.HandleAsync(command, TestContext.Current.CancellationToken));
    }
}
