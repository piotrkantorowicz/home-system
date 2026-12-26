namespace Household.UnitTests.Application;

using Household.Application.Commands.SyncCurrentPerson;
using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;
using Microsoft.Extensions.Time.Testing;

/// <summary>Unit tests for <c>SyncCurrentPersonCommandHandler</c>: storage, unit of work and bus boundaries are substituted with NSubstitute.</summary>
public sealed class SyncCurrentPersonCommandHandlerTests
{
    private readonly IPersonRepository _persons = Substitute.For<IPersonRepository>();
    private readonly IHouseholdUnitOfWork _unitOfWork = Substitute.For<IHouseholdUnitOfWork>();
    private readonly FakeTimeProvider _clock = TestClock.Create();
    private readonly SyncCurrentPersonCommandHandler _sut;

    /// <summary>Builds the system under test with substituted collaborators.</summary>
    public SyncCurrentPersonCommandHandlerTests()
        => _sut = new SyncCurrentPersonCommandHandler(_persons, _unitOfWork, _clock);

    /// <summary>When no person for subject: <c>Handle</c> registers and commits.</summary>
    [Fact]
    public async Task Handle_WhenNoPersonForSubject_RegistersAndCommits()
    {
        _persons.GetByAuthSubjectAsync("auth|new", Arg.Any<CancellationToken>())
            .Returns((Person?)null);

        var result = await _sut.HandleAsync(
            new SyncCurrentPersonCommand("auth|new", "New User", "new@x.com", null),
            TestContext.Current.CancellationToken);

        result.ShouldNotBe(Guid.Empty);
        await _persons.Received(1).AddAsync(
            Arg.Is<Person>(p => p.AuthSubject == "auth|new" && p.Email!.Value == "new@x.com"),
            Arg.Any<CancellationToken>());
        await _unitOfWork.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When person exists: <c>Handle</c> refreshes profile and commits and without adding.</summary>
    [Fact]
    public async Task Handle_WhenPersonExists_RefreshesProfileAndCommits_WithoutAdding()
    {
        var existing = Person.RegisterFromLogin(PersonId.New(), "auth|1", "Old", null, null, TestClock.UtcNow);
        _persons.GetByAuthSubjectAsync("auth|1", Arg.Any<CancellationToken>()).Returns(existing);

        var result = await _sut.HandleAsync(
            new SyncCurrentPersonCommand("auth|1", "New Name", "n@x.com", "pic"),
            TestContext.Current.CancellationToken);

        result.ShouldBe(existing.Id.Value);
        existing.DisplayName.ShouldBe("New Name");
        existing.Email!.Value.ShouldBe("n@x.com");
        await _persons.DidNotReceive().AddAsync(Arg.Any<Person>(), Arg.Any<CancellationToken>());
        await _unitOfWork.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When a parallel request registers the person before the lock is granted: <c>Handle</c> uses that person.</summary>
    [Fact]
    public async Task Handle_WhenRegisteredWhileWaitingForTheLock_UsesThatPerson()
    {
        var registered = Person.RegisterFromLogin(PersonId.New(), "auth|race", "Racer", null, null, TestClock.UtcNow);
        _persons.GetByAuthSubjectAsync("auth|race", Arg.Any<CancellationToken>()).Returns((Person?)null);
        _persons.LockAuthSubjectAsync("auth|race", Arg.Any<CancellationToken>())
            .Returns(Task.CompletedTask)
            .AndDoes(_ => _persons.GetByAuthSubjectAsync("auth|race", Arg.Any<CancellationToken>()).Returns(registered));

        var result = await _sut.HandleAsync(
            new SyncCurrentPersonCommand("auth|race", "Racer", null, null),
            TestContext.Current.CancellationToken);

        result.ShouldBe(registered.Id.Value);
        await _persons.DidNotReceive().AddAsync(Arg.Any<Person>(), Arg.Any<CancellationToken>());
    }

    /// <summary>When login email matches a managed person: <c>Handle</c> links it instead of creating.</summary>
    [Fact]
    public async Task Handle_WhenLoginEmailMatchesAManagedPerson_LinksItInsteadOfCreating()
    {
        var managed = Person.CreateManaged(PersonId.New(), "Kiddo", PersonEmail.Create("kiddo@x.com"), TestClock.UtcNow);
        _persons.GetByAuthSubjectAsync("auth|kiddo", Arg.Any<CancellationToken>()).Returns((Person?)null);
        _persons.GetByEmailAsync(
            Arg.Is<PersonEmail>(e => e.Value == "kiddo@x.com"), Arg.Any<CancellationToken>())
            .Returns(managed);

        var result = await _sut.HandleAsync(
            new SyncCurrentPersonCommand("auth|kiddo", "Kiddo Grown", "kiddo@x.com", null),
            TestContext.Current.CancellationToken);

        result.ShouldBe(managed.Id.Value);
        managed.AuthSubject.ShouldBe("auth|kiddo");
        managed.IsManaged.ShouldBeFalse();
        await _persons.DidNotReceive().AddAsync(Arg.Any<Person>(), Arg.Any<CancellationToken>());
        await _unitOfWork.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>When email matches an already linked person: <c>Handle</c> registers a new person.</summary>
    [Fact]
    public async Task Handle_WhenEmailMatchesAnAlreadyLinkedPerson_RegistersANewPerson()
    {
        var linked = Person.RegisterFromLogin(PersonId.New(), "auth|other", "Other", PersonEmail.Create("shared@x.com"), null, TestClock.UtcNow);
        _persons.GetByAuthSubjectAsync("auth|fresh", Arg.Any<CancellationToken>()).Returns((Person?)null);
        _persons.GetByEmailAsync(Arg.Any<PersonEmail>(), Arg.Any<CancellationToken>()).Returns(linked);

        await _sut.HandleAsync(
            new SyncCurrentPersonCommand("auth|fresh", "Fresh", "shared@x.com", null),
            TestContext.Current.CancellationToken);

        await _persons.Received(1).AddAsync(
            Arg.Is<Person>(p => p.AuthSubject == "auth|fresh"), Arg.Any<CancellationToken>());
    }
}
