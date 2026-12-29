namespace DietPlanner.UnitTests.Application.Workers;

#pragma warning disable IDE0005 // REASON: InternalsVisibleTo prevents Roslyn from resolving internal test types.
using DietPlanner.Application.Workers;
#pragma warning restore IDE0005
using DietPlanner.Contracts.Events;
using Household.Contracts.Interfaces;
using DietPlanner.Domain.Ledgers;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Messaging;

/// <summary>Unit tests for <c>MealReminderJob</c>: storage, unit of work and bus boundaries are substituted with NSubstitute.</summary>
public sealed class MealReminderJobTests
{
    private readonly IMealReminderCandidateQueries _queries = Substitute.For<IMealReminderCandidateQueries>();
    private readonly ISentMealReminderRepository _ledger = Substitute.For<ISentMealReminderRepository>();
    private readonly IHouseholdQueryService _persons = Substitute.For<IHouseholdQueryService>();
    private readonly IIntegrationEventBus _bus = Substitute.For<IIntegrationEventBus>();
    private readonly IUnitOfWork _uow = Substitute.For<IUnitOfWork>();
    private readonly MealReminderJob _sut;
    private static readonly DateTime Now = new(2026, 4, 28, 11, 30, 0, DateTimeKind.Utc);

    /// <summary>Builds the system under test with substituted collaborators.</summary>
    public MealReminderJobTests()
    {
        _persons.GetAuthSubjectForPersonAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns("u1");
        _persons.GetLanguageForAccountAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns((string?)null);
        _sut = new MealReminderJob(_queries, _ledger, _bus, _uow, _persons);
    }

    /// <summary>Each recipient gets the language of their own account, in both kinds of message.</summary>
    [Fact]
    public async Task RunAsync_WithSavedLanguages_WritesToEachRecipientInTheirOwn()
    {
        var polish = Guid.NewGuid();
        var undecided = Guid.NewGuid();
        _persons.GetAuthSubjectForPersonAsync(polish, Arg.Any<CancellationToken>()).Returns("u-pl");
        _persons.GetAuthSubjectForPersonAsync(undecided, Arg.Any<CancellationToken>()).Returns("u-none");
        _persons.GetLanguageForAccountAsync("u-pl", Arg.Any<CancellationToken>()).Returns("pl");
        _queries.GetDueRemindersAsync(Now, Arg.Any<CancellationToken>()).Returns([
            new MealReminderCandidate(polish, Guid.NewGuid(), "Lunch", Now.AddMinutes(10)),
            new MealReminderCandidate(undecided, Guid.NewGuid(), "Lunch", Now.AddMinutes(10))]);
        _queries.GetMissedRemindersAsync(Now, Arg.Any<CancellationToken>()).Returns([
            new MealReminderCandidate(polish, Guid.NewGuid(), "Breakfast", Now.AddHours(-2)),
            new MealReminderCandidate(undecided, Guid.NewGuid(), "Breakfast", Now.AddHours(-2))]);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        foreach (var (subject, language) in new[] { ("u-pl", "pl"), ("u-none", "en") })
        {
            await _bus.Received(1).PublishAsync(
                Arg.Is<MealReminderDueIntegrationEvent>(e => e.UserId == subject && e.Locale == language), Arg.Any<CancellationToken>());
            await _bus.Received(1).PublishAsync(
                Arg.Is<MealMissedIntegrationEvent>(e => e.UserId == subject && e.Locale == language), Arg.Any<CancellationToken>());
            // One lookup for both messages of the account.
            await _persons.Received(1).GetLanguageForAccountAsync(subject, Arg.Any<CancellationToken>());
        }
    }

    /// <summary><c>Name</c> is stable.</summary>
    [Fact]
    public void Name_IsStable() => _sut.Name.ShouldBe("MealReminderJob");

    /// <summary>When no candidates: <c>RunAsync</c> does nothing.</summary>
    [Fact]
    public async Task RunAsync_WhenNoCandidates_DoesNothing()
    {
        _queries.GetDueRemindersAsync(Now, Arg.Any<CancellationToken>()).Returns([]);
        _queries.GetMissedRemindersAsync(Now, Arg.Any<CancellationToken>()).Returns([]);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.DidNotReceive().PublishAsync(Arg.Any<MealReminderDueIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _bus.DidNotReceive().PublishAsync(Arg.Any<MealMissedIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _ledger.DidNotReceive().AddAsync(Arg.Any<SentMealReminder>(), Arg.Any<CancellationToken>());
        await _uow.DidNotReceive().CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary><c>RunAsync</c> publishes reminder event and writes ledger and per due candidate.</summary>
    [Fact]
    public async Task RunAsync_PublishesReminderEventAndWritesLedger_PerDueCandidate()
    {
        var entryId = Guid.NewGuid();
        var planned = new DateTimeOffset(Now.AddMinutes(10)).ToOffset(TimeSpan.FromHours(2));
        _queries.GetDueRemindersAsync(Now, Arg.Any<CancellationToken>())
            .Returns([new MealReminderCandidate(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), entryId, "Lunch", planned)]);
        _queries.GetMissedRemindersAsync(Now, Arg.Any<CancellationToken>()).Returns([]);
        _ledger.ExistsAsync(Arg.Any<MealEntryId>(), MealReminderKind.Reminder, Arg.Any<CancellationToken>())
            .Returns(false);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Is<MealReminderDueIntegrationEvent>(e =>
                e.UserId == "u1" && e.Locale == "en" &&
                e.MealEntryId == entryId && e.MealSlotName == "Lunch" &&
                // EqualsExact: the message prints the time with its offset.
                e.PlannedAt.EqualsExact(planned)),
            Arg.Any<CancellationToken>());

        await _ledger.Received(1).AddAsync(
            Arg.Is<SentMealReminder>(l =>
                l.MealEntryId.Value == entryId && l.Kind == MealReminderKind.Reminder),
            Arg.Any<CancellationToken>());

        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary><c>RunAsync</c> publishes missed event and writes ledger and per missed candidate.</summary>
    [Fact]
    public async Task RunAsync_PublishesMissedEventAndWritesLedger_PerMissedCandidate()
    {
        var entryId = Guid.NewGuid();
        var planned = new DateTimeOffset(Now.AddHours(-2)).ToOffset(TimeSpan.FromHours(2));
        _queries.GetDueRemindersAsync(Now, Arg.Any<CancellationToken>()).Returns([]);
        _queries.GetMissedRemindersAsync(Now, Arg.Any<CancellationToken>())
            .Returns([new MealReminderCandidate(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), entryId, "Breakfast", planned)]);
        _ledger.ExistsAsync(Arg.Any<MealEntryId>(), MealReminderKind.Missed, Arg.Any<CancellationToken>())
            .Returns(false);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Is<MealMissedIntegrationEvent>(e =>
                e.MealEntryId == entryId && e.MealSlotName == "Breakfast" && e.PlannedAt.EqualsExact(planned)),
            Arg.Any<CancellationToken>());

        await _ledger.Received(1).AddAsync(
            Arg.Is<SentMealReminder>(l => l.Kind == MealReminderKind.Missed),
            Arg.Any<CancellationToken>());
    }

    /// <summary>When ledger already has entry: <c>RunAsync</c> skips candidate.</summary>
    [Fact]
    public async Task RunAsync_WhenLedgerAlreadyHasEntry_SkipsCandidate()
    {
        var entryId = Guid.NewGuid();
        _queries.GetDueRemindersAsync(Now, Arg.Any<CancellationToken>())
            .Returns([new MealReminderCandidate(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), entryId, "Lunch", Now.AddMinutes(5))]);
        _queries.GetMissedRemindersAsync(Now, Arg.Any<CancellationToken>()).Returns([]);
        _ledger.ExistsAsync(Arg.Is<MealEntryId>(id => id.Value == entryId), MealReminderKind.Reminder,
                Arg.Any<CancellationToken>())
            .Returns(true);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        await _bus.DidNotReceive().PublishAsync(Arg.Any<MealReminderDueIntegrationEvent>(), Arg.Any<CancellationToken>());
        await _ledger.DidNotReceive().AddAsync(Arg.Any<SentMealReminder>(), Arg.Any<CancellationToken>());
        await _uow.DidNotReceive().CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>Mixed candidates: <c>RunAsync</c> publishes only for unseen and commits once.</summary>
    [Fact]
    public async Task RunAsync_MixedCandidates_PublishesOnlyForUnseenAndCommitsOnce()
    {
        var dueId1 = Guid.NewGuid();
        var dueId2 = Guid.NewGuid();
        var missedId = Guid.NewGuid();

        _queries.GetDueRemindersAsync(Now, Arg.Any<CancellationToken>())
            .Returns([
                new MealReminderCandidate(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), dueId1, "Lunch", Now.AddMinutes(10)),
                new MealReminderCandidate(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), dueId2, "Snack", Now.AddMinutes(20))
            ]);
        _queries.GetMissedRemindersAsync(Now, Arg.Any<CancellationToken>())
            .Returns([new MealReminderCandidate(Guid.Parse("db6cd388-0abf-538a-8503-dd3358d93458"), missedId, "Breakfast", Now.AddHours(-2))]);

        // dueId1 already sent; dueId2 and missedId fresh
        _ledger.ExistsAsync(Arg.Is<MealEntryId>(id => id.Value == dueId1), MealReminderKind.Reminder, Arg.Any<CancellationToken>())
            .Returns(true);
        _ledger.ExistsAsync(Arg.Is<MealEntryId>(id => id.Value == dueId2), MealReminderKind.Reminder, Arg.Any<CancellationToken>())
            .Returns(false);
        _ledger.ExistsAsync(Arg.Is<MealEntryId>(id => id.Value == missedId), MealReminderKind.Missed, Arg.Any<CancellationToken>())
            .Returns(false);

        await _sut.RunAsync(Now, TestContext.Current.CancellationToken);

        // dueId1 skipped
        await _bus.DidNotReceive().PublishAsync(
            Arg.Is<MealReminderDueIntegrationEvent>(e => e.MealEntryId == dueId1),
            Arg.Any<CancellationToken>());
        // dueId2 published
        await _bus.Received(1).PublishAsync(
            Arg.Is<MealReminderDueIntegrationEvent>(e => e.MealEntryId == dueId2),
            Arg.Any<CancellationToken>());
        // missedId published
        await _bus.Received(1).PublishAsync(
            Arg.Is<MealMissedIntegrationEvent>(e => e.MealEntryId == missedId),
            Arg.Any<CancellationToken>());

        await _ledger.Received(2).AddAsync(Arg.Any<SentMealReminder>(), Arg.Any<CancellationToken>());
        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }
}
