namespace DietPlanner.UnitTests.Application.Workers;

#pragma warning disable IDE0005 // REASON: InternalsVisibleTo prevents Roslyn from resolving internal test types.
using DietPlanner.Application.Workers;
#pragma warning restore IDE0005
using DietPlanner.Contracts.Events;
using DietPlanner.Domain.Ledgers;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Household.Contracts.Interfaces;
using Microsoft.Extensions.Options;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Messaging;

/// <summary>Unit tests for <c>PlannedMealsJob</c>: storage, unit of work and bus boundaries are substituted with NSubstitute.</summary>
public sealed class PlannedMealsJobTests
{
    private static readonly DateTime Now = new(2026, 4, 28, 11, 30, 0, DateTimeKind.Utc);
    private static readonly DateOnly Monday = new(2026, 5, 4);

    private readonly IPlannedMealNoticeRepository _notices = Substitute.For<IPlannedMealNoticeRepository>();
    private readonly IIntegrationEventBus _bus = Substitute.For<IIntegrationEventBus>();
    private readonly IUnitOfWork _uow = Substitute.For<IUnitOfWork>();
    private readonly IHouseholdQueryService _households = Substitute.For<IHouseholdQueryService>();
    private readonly HouseholdContextMember _ann = new(Guid.NewGuid(), "Ann", "Owner", false, "ann");
    private readonly HouseholdContextMember _cleo = new(Guid.NewGuid(), "Cleo", "Adult", false, "cleo");
    private readonly HouseholdContextMember _ben = new(Guid.NewGuid(), "Ben", "Adult", false, "ben");
    private readonly PlannedMealsJob _sut;

    /// <summary>A household of Ann, Cleo and Ben, who reads the app in Polish.</summary>
    public PlannedMealsJobTests()
    {
        _households.GetAuthSubjectForPersonAsync(_ben.PersonId, Arg.Any<CancellationToken>()).Returns("ben");
        _households.GetLanguageForAccountAsync("ben", Arg.Any<CancellationToken>()).Returns("pl");
        BenLivesWith(_ann, _cleo, _ben);
        _sut = new PlannedMealsJob(_notices, _bus, _uow, _households,
            Options.Create(new DietReminderTickServiceOptions { PlannedMealsQuietSeconds = 90 }));
    }

    /// <summary><c>Name</c> is stable.</summary>
    [Fact]
    public void Name_IsStable() => _sut.Name.ShouldBe("PlannedMealsJob");

    /// <summary>Meals by one planner become one message with their number and first and last day, whatever their order.</summary>
    [Fact]
    public async Task RunAsync_SeveralMealsByOnePlanner_PublishesOneMessage()
    {
        Settled((_ann, Monday.AddDays(2)), (_ann, Monday), (_ann, Monday.AddDays(1)));

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        Published().ShouldHaveSingleItem().ShouldSatisfyAllConditions(
            e => e.UserId.ShouldBe("ben"),
            e => e.Locale.ShouldBe("pl"),
            e => e.PlannedByName.ShouldBe("Ann"),
            e => e.MealCount.ShouldBe(3),
            e => e.FirstDate.ShouldBe(Monday),
            e => e.LastDate.ShouldBe(Monday.AddDays(2)),
            e => e.OccurredAt.ShouldBe(Now));
        _notices.Received(3).Remove(Arg.Any<PlannedMealNotice>());
        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>Two people who plan for the same person cause a message each.</summary>
    [Fact]
    public async Task RunAsync_TwoPlanners_PublishesOneMessageEach()
    {
        Settled((_ann, Monday), (_cleo, Monday));

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        Published().Select(e => (e.PlannedByName, e.MealCount)).ShouldBe([("Ann", 1), ("Cleo", 1)], ignoreOrder: true);
    }

    /// <summary>The quiet time comes from the options.</summary>
    [Fact]
    public async Task RunAsync_AsksForPlannersWhoHaveBeenQuietForTheConfiguredTime()
    {
        Settled();

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _notices.Received(1).GetSettledAsync(Now.AddSeconds(-90), Arg.Any<CancellationToken>());
        await _uow.DidNotReceive().CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>A person who has no login any more gets no message, and the notice does not stay behind.</summary>
    [Fact]
    public async Task RunAsync_PersonWithoutLogin_RemovesTheNoticeWithoutAMessage()
    {
        _households.GetAuthSubjectForPersonAsync(_ben.PersonId, Arg.Any<CancellationToken>()).Returns((string?)null);
        Settled((_ann, Monday));

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await ShouldHaveDroppedTheNoticeAsync();
    }

    /// <summary>A planner who has left the household cannot be named any more, so nothing is sent.</summary>
    [Fact]
    public async Task RunAsync_PlannerHasLeftTheHousehold_RemovesTheNoticeWithoutAMessage()
    {
        BenLivesWith(_cleo, _ben);
        Settled((_ann, Monday));

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await ShouldHaveDroppedTheNoticeAsync();
    }

    private void BenLivesWith(params HouseholdContextMember[] members)
        => _households.GetHouseholdContextForUserAsync("ben", Arg.Any<CancellationToken>())
            .Returns(new HouseholdContext(Guid.NewGuid(), _ben.PersonId, "Adult", members));

    private void Settled(params (HouseholdContextMember Planner, DateOnly Date)[] meals)
        => _notices.GetSettledAsync(Arg.Any<DateTime>(), Arg.Any<CancellationToken>()).Returns(
            [.. meals.Select(m => (PlannedMealNotice.Create(MealEntryId.New(), _ben.PersonId, m.Planner.PersonId, Now.AddMinutes(-5)), m.Date))]);

    private List<MealsPlannedIntegrationEvent> Published()
        => [.. _bus.ReceivedCalls().SelectMany(call => call.GetArguments()).OfType<MealsPlannedIntegrationEvent>()];

    private async Task ShouldHaveDroppedTheNoticeAsync()
    {
        Published().ShouldBeEmpty();
        _notices.Received(1).Remove(Arg.Any<PlannedMealNotice>());
        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }
}
