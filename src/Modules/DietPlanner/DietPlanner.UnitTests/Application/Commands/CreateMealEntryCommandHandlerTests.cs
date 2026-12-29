namespace DietPlanner.UnitTests.Application.Commands;

using DietPlanner.Application.Commands.CreateMealEntry;
using DietPlanner.Application.Households;
using DietPlanner.Application.OperationReceipts;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Ledgers;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Household.Contracts.Interfaces;
using Microsoft.Extensions.Time.Testing;
using Shared.Abstractions.Core.Domain;

/// <summary>Unit tests for <c>CreateMealEntryCommandHandler</c>: storage, unit of work and bus boundaries are substituted with NSubstitute.</summary>
public sealed class CreateMealEntryCommandHandlerTests
{
    private readonly IMealEntryRepository _repository = Substitute.For<IMealEntryRepository>();
    private readonly IMealScheduleConfigRepository _scheduleRepository =
        Substitute.For<IMealScheduleConfigRepository>();
    private readonly IRecipeRepository _recipeRepository = Substitute.For<IRecipeRepository>();
    private readonly IPlannedMealNoticeRepository _notices = Substitute.For<IPlannedMealNoticeRepository>();
    private readonly IUnitOfWork _unitOfWork = Substitute.For<IUnitOfWork>();
    private readonly FakeTimeProvider _clock = TestClock.Create();
    private readonly CreateMealEntryCommandHandler _sut;

    /// <summary>Builds the system under test with substituted collaborators.</summary>
    public CreateMealEntryCommandHandlerTests()
    {
        _recipeRepository.GetByIdAsync(Arg.Any<RecipeId>(), Arg.Any<CancellationToken>())
            .Returns(ci => Recipe.Create(ci.Arg<RecipeId>(), "Oats", null, null, 1, null, "user-1", TestClock.UtcNow));
        _sut = CreateHandler(TestHouseholds.Solo());
    }

    private CreateMealEntryCommandHandler CreateHandler(HouseholdRosterProvider households)
        => new(_repository, _scheduleRepository, _recipeRepository, _notices, _unitOfWork, _clock, households,
            new OperationReplay(Substitute.For<IOperationReceiptRepository>()));

    /// <summary>Only a member with a login, other than the planner, has to be told about the meal.</summary>
    /// <param name="forSelf">Whether the planner names themselves.</param>
    /// <param name="subject">The login of the person the meal is for.</param>
    /// <param name="notices">How many notices are stored.</param>
    [Theory]
    [InlineData(false, "user-2", 1)]
    [InlineData(false, null, 0)]
    [InlineData(true, "user-1", 0)]
    public async Task HandleAsync_ForAPersonInTheHousehold_StoresANoticeOnlyWhenSomebodyElseCanReadIt(
        bool forSelf, string? subject, int notices)
    {
        var planner = Guid.NewGuid();
        var person = forSelf ? planner : Guid.NewGuid();
        List<HouseholdContextMember> members = [new(planner, "Ann", "Owner", false, "user-1")];
        if (!forSelf)
            members.Add(new(person, "Ben", "Adult", subject is null, subject));
        var schedule = MealScheduleConfig.Create(MealScheduleConfigId.New(), person, [("Lunch", new TimeOnly(12, 0))], TestClock.UtcNow);
        _scheduleRepository.GetByPersonIdAsync(person, Arg.Any<CancellationToken>()).Returns(schedule);
        var sut = CreateHandler(TestHouseholds.With(new HouseholdContext(Guid.NewGuid(), planner, "Owner", members)));

        var id = await sut.HandleAsync(
            new CreateMealEntryCommand(planner, new DateOnly(2024, 3, 15), schedule.Slots.Single().Id.Value, Guid.NewGuid(),
                1m, null, null, null, "user-1", ForPersonId: person),
            TestContext.Current.CancellationToken);

        await _notices.Received(notices).AddAsync(
            Arg.Is<PlannedMealNotice>(n => n.MealEntryId.Value == id && n.PersonId == person
                && n.PlannedByPersonId == planner && n.CreatedAt == TestClock.UtcNow),
            Arg.Any<CancellationToken>());
        _notices.ReceivedCalls().Count().ShouldBe(notices);
    }

    /// <summary>With valid command: <c>HandleAsync</c> adds meal entry and commits.</summary>
    [Fact]
    public async Task HandleAsync_WithValidCommand_AddsMealEntryAndCommits()
    {
        var schedule = MealScheduleConfig.Create(
            MealScheduleConfigId.New(),
            Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"),
            [("Breakfast", new TimeOnly(7, 0))],
            TestClock.UtcNow);
        var slot = schedule.Slots.Single();
        _scheduleRepository.GetByPersonIdAsync(Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), Arg.Any<CancellationToken>()).Returns(schedule);

        var recipeId = Guid.NewGuid();
        var date = new DateOnly(2024, 3, 15);
        var command = new CreateMealEntryCommand(
            Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), date, slot.Id.Value, recipeId, 1.5m, null, null, null, "user-1");

        var id = await _sut.HandleAsync(command, TestContext.Current.CancellationToken);

        id.ShouldNotBe(Guid.Empty);
        await _repository.Received(1).AddAsync(
            Arg.Is<MealEntry>(m => m.PersonId == Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb") && m.MealSlotId == slot.Id),
            Arg.Any<CancellationToken>());
        await _unitOfWork.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When slot does not exist: <c>HandleAsync</c> throws not found exception.</summary>
    [Fact]
    public async Task HandleAsync_WhenSlotDoesNotExist_ThrowsNotFoundException()
    {
        var schedule = MealScheduleConfig.Create(
            MealScheduleConfigId.New(),
            Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"),
            [("Breakfast", new TimeOnly(7, 0))],
            TestClock.UtcNow);
        _scheduleRepository.GetByPersonIdAsync(Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), Arg.Any<CancellationToken>()).Returns(schedule);

        var command = new CreateMealEntryCommand(
            Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), new DateOnly(2024, 3, 15), Guid.NewGuid(), Guid.NewGuid(), 1m, null, null, null, "user-1");

        await Should.ThrowAsync<NotFoundException>(
            () => _sut.HandleAsync(command, TestContext.Current.CancellationToken));
    }

    /// <summary>When schedule missing: <c>HandleAsync</c> throws not found exception.</summary>
    [Fact]
    public async Task HandleAsync_WhenScheduleMissing_ThrowsNotFoundException()
    {
        _scheduleRepository.GetByPersonIdAsync(Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), Arg.Any<CancellationToken>())
            .Returns((MealScheduleConfig?)null);

        var command = new CreateMealEntryCommand(
            Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb"), new DateOnly(2024, 3, 15), Guid.NewGuid(), Guid.NewGuid(), 1m, null, null, null, "user-1");

        await Should.ThrowAsync<NotFoundException>(
            () => _sut.HandleAsync(command, TestContext.Current.CancellationToken));
    }
}
