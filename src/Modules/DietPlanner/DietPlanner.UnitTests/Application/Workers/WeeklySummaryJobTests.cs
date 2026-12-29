namespace DietPlanner.UnitTests.Application.Workers;

#pragma warning disable IDE0005 // REASON: InternalsVisibleTo prevents Roslyn from resolving internal test types.
#pragma warning restore IDE0005
using System.Globalization;
using DietPlanner.Application.Workers;
using DietPlanner.Contracts.Events;
using DietPlanner.Domain.Ledgers;
using DietPlanner.Domain.Repositories;
using Household.Contracts.Interfaces;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute.ExceptionExtensions;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Messaging;

/// <summary>Unit tests for <c>WeeklySummaryJob</c>: storage, unit of work and bus boundaries are substituted with NSubstitute.</summary>
public sealed class WeeklySummaryJobTests
{
    private readonly IWeeklySummaryCandidateQueries _queries =
        Substitute.For<IWeeklySummaryCandidateQueries>();
    private readonly IWeeklySummaryStateRepository _stateRepo =
        Substitute.For<IWeeklySummaryStateRepository>();
    private readonly IHouseholdQueryService _persons = Substitute.For<IHouseholdQueryService>();
    private readonly IIntegrationEventBus _bus = Substitute.For<IIntegrationEventBus>();
    private readonly IUnitOfWork _uow = Substitute.For<IUnitOfWork>();
    private readonly WeeklySummaryJob _sut;

    // Sunday 08:15 UTC — configured day=Sunday, time=08:00
    private static readonly DateTime Now = new(2026, 4, 26, 8, 15, 0, DateTimeKind.Utc);

    private static readonly TimeZoneInfo Warsaw = TimeZoneInfo.FindSystemTimeZoneById("Europe/Warsaw");

    private static readonly WeeklyStats DefaultStats = new(
        TotalKcal: 12000,
        TargetKcal: 14000,
        AvgWaterLiters: 1.8m,
        WeightDeltaKg: -0.5m,
        MealsCompleted: 18,
        MealsPlanned: 21);

    private static WeeklySummaryCandidate MakeCandidate(
        Guid personId = default,
        DayOfWeek day = DayOfWeek.Sunday,
        string time = "08:00",
        DateTime? lastAt = null,
        TimeZoneInfo? timeZone = null)
        => new(personId == Guid.Empty ? Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458") : personId, timeZone ?? TimeZoneInfo.Utc, day, TimeOnly.Parse(time, CultureInfo.InvariantCulture), lastAt);

    /// <summary>Builds the system under test with substituted collaborators.</summary>
    public WeeklySummaryJobTests()
    {
        _persons.GetAuthSubjectForPersonAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns("u1");
        _persons.GetLanguageForAccountAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns((string?)null);
        _sut = new WeeklySummaryJob(_queries, _stateRepo, _bus, _uow, _persons, NullLogger<WeeklySummaryJob>.Instance);
    }

    /// <summary>A failed language lookup leaves the state alone, so that the summary does not count as sent.</summary>
    [Fact]
    public async Task RunAsync_WhenTheLanguageLookupFails_DoesNotRecordTheSummary()
    {
        var lastAt = Now.AddDays(-7);
        var existing = WeeklySummaryState.Create(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), lastAt);
        _stateRepo.GetByPersonIdAsync(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Arg.Any<CancellationToken>()).Returns(existing);
        _persons.GetLanguageForAccountAsync("u1", Arg.Any<CancellationToken>()).ThrowsAsync(new TimeoutException());
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([MakeCandidate(lastAt: lastAt)]);
        _queries.GetStatsAsync(Arg.Any<Guid>(), Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);

        await Should.ThrowAsync<TimeoutException>(() => _sut.RunAsync(Now, TestContext.Current.CancellationToken));

        existing.LastWeeklySummaryAt.ShouldBe(lastAt);
    }

    /// <summary>The summary is written in the language saved with the account.</summary>
    [Fact]
    public async Task RunAsync_WithASavedLanguage_WritesInThatLanguage()
    {
        _persons.GetLanguageForAccountAsync("u1", Arg.Any<CancellationToken>()).Returns("pl");
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([MakeCandidate()]);
        _queries.GetStatsAsync(Arg.Any<Guid>(), Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Is<WeeklySummaryDueIntegrationEvent>(e => e.Locale == "pl"), Arg.Any<CancellationToken>());
    }

    /// <summary><c>Name</c> is stable.</summary>
    [Fact]
    public void Name_IsStable() => _sut.Name.ShouldBe("WeeklySummaryJob");

    /// <summary>When no candidates: <c>RunAsync</c> does nothing.</summary>
    [Fact]
    public async Task RunAsync_WhenNoCandidates_DoesNothing()
    {
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([]);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.DidNotReceive().PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _uow.DidNotReceive().CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When wrong day of week: <c>RunAsync</c> skips candidate.</summary>
    [Fact]
    public async Task RunAsync_WhenWrongDayOfWeek_SkipsCandidate()
    {
        // Now is Sunday, candidate configured for Monday
        var candidate = MakeCandidate(day: DayOfWeek.Monday);
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.DidNotReceive().PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _uow.DidNotReceive().CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When time not yet reached: <c>RunAsync</c> skips candidate.</summary>
    [Fact]
    public async Task RunAsync_WhenTimeNotYetReached_SkipsCandidate()
    {
        // Now is 08:15, candidate configured for 09:00
        var candidate = MakeCandidate(time: "09:00");
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.DidNotReceive().PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _uow.DidNotReceive().CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When sent within last 7 days: <c>RunAsync</c> skips candidate.</summary>
    [Fact]
    public async Task RunAsync_WhenSentWithinLast7Days_SkipsCandidate()
    {
        // Last summary was 3 days ago — within dedup window
        var candidate = MakeCandidate(lastAt: Now.AddDays(-3));
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.DidNotReceive().PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _uow.DidNotReceive().CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When first summary ever: <c>RunAsync</c> publishes and creates new state.</summary>
    [Fact]
    public async Task RunAsync_WhenFirstSummaryEver_PublishesAndCreatesNewState()
    {
        var candidate = MakeCandidate(lastAt: null);
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);
        _queries.GetStatsAsync(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);
        _stateRepo.GetByPersonIdAsync(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Arg.Any<CancellationToken>())
            .Returns((WeeklySummaryState?)null);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        var expectedWeekEnd = DateOnly.FromDateTime(Now).AddDays(-1); // 2026-04-25
        var expectedWeekStart = expectedWeekEnd.AddDays(-6);            // 2026-04-19

        await _bus.Received(1).PublishAsync(
            Arg.Is<WeeklySummaryDueIntegrationEvent>(e =>
                e.UserId == "u1" &&
                e.Locale == "en" &&
                e.WeekStart == expectedWeekStart &&
                e.WeekEnd == expectedWeekEnd &&
                e.TotalKcal == 12000 &&
                e.TargetKcal == 14000 &&
                e.MealsCompleted == 18 &&
                e.MealsPlanned == 21),
            Arg.Any<CancellationToken>());

        await _stateRepo.Received(1).AddAsync(
            Arg.Is<WeeklySummaryState>(s => s.PersonId == Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458") && s.LastWeeklySummaryAt == Now),
            Arg.Any<CancellationToken>());

        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When seven days elapsed: <c>RunAsync</c> publishes and updates existing state.</summary>
    [Fact]
    public async Task RunAsync_WhenSevenDaysElapsed_PublishesAndUpdatesExistingState()
    {
        var lastAt = Now.AddDays(-7);
        var candidate = MakeCandidate(lastAt: lastAt);
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);
        _queries.GetStatsAsync(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);

        var existing = WeeklySummaryState.Create(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), lastAt);
        _stateRepo.GetByPersonIdAsync(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Arg.Any<CancellationToken>()).Returns(existing);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _stateRepo.DidNotReceive().AddAsync(Arg.Any<WeeklySummaryState>(), Arg.Any<CancellationToken>());
        existing.LastWeeklySummaryAt.ShouldBe(Now);
        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>Exactly at 7 day boundary: <c>RunAsync</c> is eligible.</summary>
    [Fact]
    public async Task RunAsync_ExactlyAt7DayBoundary_IsEligible()
    {
        // Exactly 7 days ago → boundary inclusive
        var candidate = MakeCandidate(lastAt: Now.AddDays(-7));
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);
        _queries.GetStatsAsync(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);
        _stateRepo.GetByPersonIdAsync(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Arg.Any<CancellationToken>())
            .Returns(WeeklySummaryState.Create(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Now.AddDays(-7)));

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
    }

    /// <summary>Exactly at configured time: <c>RunAsync</c> is eligible.</summary>
    [Fact]
    public async Task RunAsync_ExactlyAtConfiguredTime_IsEligible()
    {
        // Now matches the configured time exactly
        var nowExact = new DateTime(2026, 4, 26, 8, 0, 0, DateTimeKind.Utc);
        var candidate = MakeCandidate(time: "08:00");
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);
        _queries.GetStatsAsync(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);
        _stateRepo.GetByPersonIdAsync(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Arg.Any<CancellationToken>())
            .Returns((WeeklySummaryState?)null);

        await _sut.RunAsync(nowExact, TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
    }

    /// <summary>Multiple eligible users: <c>RunAsync</c> commits once.</summary>
    [Fact]
    public async Task RunAsync_MultipleEligibleUsers_CommitsOnce()
    {
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>())
            .Returns([MakeCandidate(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458")), MakeCandidate(Guid.Parse("256bfca0-761e-5058-8d12-d39fd1b216f2"))]);
        _queries.GetStatsAsync(Arg.Any<Guid>(), Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);
        _stateRepo.GetByPersonIdAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>())
            .Returns((WeeklySummaryState?)null);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.Received(2).PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>Figures of one person out of range: <c>RunAsync</c> still publishes and commits for the others.</summary>
    [Fact]
    public async Task RunAsync_WhenOnePersonsFiguresAreOutOfRange_PublishesForTheOthers()
    {
        var (failing, other) = (Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), Guid.Parse("256bfca0-761e-5058-8d12-d39fd1b216f2"));
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([MakeCandidate(failing), MakeCandidate(other)]);
        _queries.GetStatsAsync(failing, Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .ThrowsAsync(new OverflowException());
        _queries.GetStatsAsync(other, Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _stateRepo.Received(1).AddAsync(
            Arg.Is<WeeklySummaryState>(s => s.PersonId == other), Arg.Any<CancellationToken>());
        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>Warsaw user, local Sunday already begun while UTC is still Saturday: <c>RunAsync</c> publishes for the local week.</summary>
    [Fact]
    public async Task RunAsync_LocalDayAheadOfUtc_PublishesForLocalWeek()
    {
        // Saturday 23:30 UTC = Sunday 01:30 CEST; summary configured Sunday 01:00 local
        var now = new DateTime(2026, 4, 25, 23, 30, 0, DateTimeKind.Utc);
        var candidate = MakeCandidate(time: "01:00", timeZone: Warsaw);
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);
        _queries.GetStatsAsync(Arg.Any<Guid>(), Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);

        await _sut.RunAsync(now, TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Is<WeeklySummaryDueIntegrationEvent>(e =>
                e.WeekEnd == new DateOnly(2026, 4, 25) && e.WeekStart == new DateOnly(2026, 4, 19)),
            Arg.Any<CancellationToken>());
    }

    /// <summary>Spring-forward week: <c>RunAsync</c> sends at the same local time although the UTC gap is an hour short of 7 days.</summary>
    [Fact]
    public async Task RunAsync_WeekAfterSpringForward_SendsAtSameLocalTime()
    {
        // Last sent Sun 2026-03-22 08:00 CET (07:00 UTC); now Sun 2026-03-29 08:00 CEST (06:00 UTC) —
        // 7 days minus 1 hour in UTC, but a full week on the wall clock.
        var lastAt = new DateTime(2026, 3, 22, 7, 0, 0, DateTimeKind.Utc);
        var now = new DateTime(2026, 3, 29, 6, 0, 0, DateTimeKind.Utc);
        var candidate = MakeCandidate(lastAt: lastAt, timeZone: Warsaw);
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);
        _queries.GetStatsAsync(Arg.Any<Guid>(), Arg.Any<DateOnly>(), Arg.Any<DateOnly>(), Arg.Any<CancellationToken>())
            .Returns(DefaultStats);
        _stateRepo.GetByPersonIdAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>())
            .Returns(WeeklySummaryState.Create(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), lastAt));

        await _sut.RunAsync(now, TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
    }

    /// <summary>Fall-back day, before the local send time: <c>RunAsync</c> waits for the wall clock.</summary>
    [Fact]
    public async Task RunAsync_FallBackDayBeforeLocalTime_SkipsCandidate()
    {
        // Sun 2026-10-25, clocks went back at 03:00 CEST → CET. 06:30 UTC = 07:30 CET, summary at 08:00 local.
        var now = new DateTime(2026, 10, 25, 6, 30, 0, DateTimeKind.Utc);
        var candidate = MakeCandidate(timeZone: Warsaw);
        _queries.GetCandidatesAsync(Arg.Any<CancellationToken>()).Returns([candidate]);

        await _sut.RunAsync(now, TestContext.Current.CancellationToken);

        await _bus.DidNotReceive().PublishAsync(
            Arg.Any<WeeklySummaryDueIntegrationEvent>(), Arg.Any<CancellationToken>());
    }
}
