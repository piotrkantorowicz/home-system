namespace DietPlanner.UnitTests.Application.EventHandlers;

#pragma warning disable IDE0005 // REASON: InternalsVisibleTo prevents Roslyn from resolving internal test types.
using System.Globalization;
using DietPlanner.Application.EventHandlers;
#pragma warning restore IDE0005
using DietPlanner.Contracts.Events;
using Household.Contracts.Interfaces;
using DietPlanner.Domain.Aggregates;
using DietPlanner.Domain.Events;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Microsoft.Extensions.Time.Testing;
using Shared.Abstractions.Messaging;

/// <summary>Unit tests for <c>GoalMilestoneEvaluator</c>: storage, unit of work and bus boundaries are substituted with NSubstitute.</summary>
public sealed class GoalMilestoneEvaluatorTests
{
    private static readonly Guid PersonId = Guid.Parse("d35a2a2a-d1d1-55ed-90a7-348c3da59deb");
    private static readonly DateOnly Today = TestClock.Today;

    private readonly IUserProfileRepository _profiles = Substitute.For<IUserProfileRepository>();
    private readonly IWeightEntryRepository _entries = Substitute.For<IWeightEntryRepository>();
    private readonly IDietReminderSettingsRepository _settings = Substitute.For<IDietReminderSettingsRepository>();
    private readonly IHouseholdQueryService _persons = Substitute.For<IHouseholdQueryService>();
    private readonly IIntegrationEventBus _bus = Substitute.For<IIntegrationEventBus>();
    private readonly FakeTimeProvider _clock = TestClock.Create();
    private readonly UserProfile _profile = UserProfile.Create(
        UserProfileId.New(), PersonId, null, null, null, null, 70m, null, TestClock.UtcNow);
    private readonly GoalMilestoneEvaluator _sut;

    /// <summary>Builds the system under test: a profile aiming for 70 kg and 72 kg logged yesterday.</summary>
    public GoalMilestoneEvaluatorTests()
    {
        _persons.GetAuthSubjectForPersonAsync(PersonId, Arg.Any<CancellationToken>()).Returns("user-1");
        _persons.GetLanguageForAccountAsync("user-1", Arg.Any<CancellationToken>()).Returns((string?)null);
        _profiles.GetByPersonIdAsync(PersonId, Arg.Any<CancellationToken>()).Returns(_profile);
        _entries.GetLatestByPersonAsync(PersonId, null, Arg.Any<CancellationToken>())
            .Returns(Entry(Today.AddDays(-1), 72m));
        _sut = new GoalMilestoneEvaluator(_profiles, _entries, _settings, _bus, _persons, _clock);
    }

    /// <summary>Without saved settings alerts are on: a reached target is published and recorded.</summary>
    [Fact]
    public async Task HandleAsync_WhenTargetReached_PublishesAndRecords()
    {
        await HandleAsync(69.5m);

        await _bus.Received(1).PublishAsync(
            Arg.Is<GoalMilestoneReachedIntegrationEvent>(e =>
                e.UserId == "user-1" &&
                e.Locale == "en" &&
                e.GoalKind == "WeightTarget" &&
                e.Value == 70m &&
                e.MilestoneLabel.Contains("70") &&
                e.OccurredAt == _clock.GetUtcNow().UtcDateTime),
            Arg.Any<CancellationToken>());
        _profiles.Received(1).Update(_profile);
        _profile.TargetWeightReachedAt.ShouldBe(_clock.GetUtcNow().UtcDateTime);
    }

    /// <summary>The label is English, without the zeros that the database adds, whatever the culture of the server.</summary>
    /// <param name="stored">The target weight as the database returns it.</param>
    /// <param name="expected">The label.</param>
    [Theory]
    [InlineData("70.50", "Reached target weight of 70.5 kg")]
    [InlineData("70.00", "Reached target weight of 70 kg")]
    public async Task HandleAsync_WritesTheTargetWithoutZerosAtTheEnd(string stored, string expected)
    {
        var target = decimal.Parse(stored, CultureInfo.InvariantCulture);
        _profiles.GetByPersonIdAsync(PersonId, Arg.Any<CancellationToken>()).Returns(
            UserProfile.Create(UserProfileId.New(), PersonId, null, null, null, null, target, null, TestClock.UtcNow));
        var culture = CultureInfo.CurrentCulture;
        CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("pl-PL");
        try
        {
            await HandleAsync(69.5m);
        }
        finally
        {
            CultureInfo.CurrentCulture = culture;
        }

        await _bus.Received(1).PublishAsync(
            Arg.Is<GoalMilestoneReachedIntegrationEvent>(e => e.MilestoneLabel == expected), Arg.Any<CancellationToken>());
    }

    /// <summary>The message is written in the language saved with the account.</summary>
    [Fact]
    public async Task HandleAsync_WithASavedLanguage_PublishesInThatLanguage()
    {
        _persons.GetLanguageForAccountAsync("user-1", Arg.Any<CancellationToken>()).Returns("pl");

        await HandleAsync(69.5m);

        await _bus.Received(1).PublishAsync(
            Arg.Is<GoalMilestoneReachedIntegrationEvent>(e => e.Locale == "pl"), Arg.Any<CancellationToken>());
    }

    /// <summary>An entry short of the target changes nothing.</summary>
    [Fact]
    public async Task HandleAsync_WhenTargetNotReached_DoesNothing()
    {
        await HandleAsync(71m);

        await AssertNothingPublishedAsync();
        _profiles.DidNotReceive().Update(Arg.Any<UserProfile>());
    }

    /// <summary>A person without a profile has no target.</summary>
    [Fact]
    public async Task HandleAsync_WithoutProfile_DoesNothing()
    {
        _profiles.GetByPersonIdAsync(PersonId, Arg.Any<CancellationToken>()).Returns((UserProfile?)null);

        await HandleAsync(69m);

        await AssertNothingPublishedAsync();
    }

    /// <summary>With alerts switched off the target is still recorded, but nothing is sent.</summary>
    [Fact]
    public async Task HandleAsync_WhenGoalAlertsDisabled_RecordsWithoutPublishing()
    {
        var settings = DietReminderSettings.Create(
            DietReminderSettingsId.New(), PersonId, TestClock.UtcNow, goalAlertsEnabled: false);
        _settings.GetByPersonIdAsync(PersonId, Arg.Any<CancellationToken>()).Returns(settings);

        await HandleAsync(69m);

        await AssertNothingPublishedAsync();
        _profile.TargetWeightReachedAt.ShouldNotBeNull();
    }

    /// <summary>A person who cannot sign in gets no notification.</summary>
    [Fact]
    public async Task HandleAsync_WithoutAuthSubject_PublishesNothing()
    {
        _persons.GetAuthSubjectForPersonAsync(PersonId, Arg.Any<CancellationToken>()).Returns((string?)null);

        await HandleAsync(69m);

        await AssertNothingPublishedAsync();
    }

    /// <summary>A corrected entry is compared with the entry before it, not with its own stored row.</summary>
    [Fact]
    public async Task HandleAsync_WhenEntryCorrected_LeavesItselfOut()
    {
        var corrected = Entry(Today, 69m);
        _entries.GetByPersonAndDateAsync(PersonId, Today, Arg.Any<CancellationToken>()).Returns(corrected);
        _entries.GetLatestByPersonAsync(PersonId, corrected.Id, Arg.Any<CancellationToken>())
            .Returns(Entry(Today.AddDays(-1), 72m));
        _entries.GetLatestByPersonAsync(PersonId, null, Arg.Any<CancellationToken>()).Returns(corrected);

        await HandleAsync(69m);

        await _bus.Received(1).PublishAsync(
            Arg.Any<GoalMilestoneReachedIntegrationEvent>(), Arg.Any<CancellationToken>());
    }

    private Task HandleAsync(decimal weightKg)
        => _sut.HandleAsync(
            new WeightEntryAddedDomainEvent(PersonId, weightKg, Today), TestContext.Current.CancellationToken);

    private Task AssertNothingPublishedAsync()
        => _bus.DidNotReceive().PublishAsync(
            Arg.Any<GoalMilestoneReachedIntegrationEvent>(), Arg.Any<CancellationToken>());

    private static WeightEntry Entry(DateOnly date, decimal weightKg)
        => WeightEntry.Create(WeightEntryId.New(), PersonId, date, weightKg, TestClock.UtcNow);
}
