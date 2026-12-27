namespace Household.UnitTests.Application;

using Household.Application.Commands.RenameManagedMember;
using Household.Application.Common;
using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.Exceptions;
using Household.Domain.ValueObjects;
using Microsoft.Extensions.Time.Testing;
using Shared.Abstractions.Core.Domain;
using HouseholdAggregate = Household.Domain.Aggregates.Household;

/// <summary>Unit tests for <c>RenameManagedMemberCommandHandler</c>: storage and unit of work are substituted with NSubstitute.</summary>
public sealed class RenameManagedMemberCommandHandlerTests
{
    private readonly IPersonRepository _persons = Substitute.For<IPersonRepository>();
    private readonly IHouseholdRepository _households = Substitute.For<IHouseholdRepository>();
    private readonly IHouseholdUnitOfWork _uow = Substitute.For<IHouseholdUnitOfWork>();
    private readonly FakeTimeProvider _clock = TestClock.Create();
    private readonly RenameManagedMemberCommandHandler _sut;

    private readonly Person _owner = Person.RegisterFromLogin(PersonId.New(), "auth|owner", "Owner", null, null, TestClock.UtcNow);
    private readonly Person _managed = Person.CreateManaged(PersonId.New(), "Kiddo", null, TestClock.UtcNow);
    private readonly HouseholdAggregate _household;

    /// <summary>Builds the system under test with substituted collaborators.</summary>
    public RenameManagedMemberCommandHandlerTests()
    {
        _household = HouseholdAggregate.Create(HouseholdId.New(), "Home", _owner.Id, TestClock.UtcNow);
        _household.AddMember(_managed.Id, HouseholdRole.Child, TestClock.UtcNow);
        _sut = new RenameManagedMemberCommandHandler(
            new HouseholdAccessService(_persons, _households), _persons, _uow, _clock);

        _persons.GetByAuthSubjectAsync("auth|owner", Arg.Any<CancellationToken>()).Returns(_owner);
        _persons.GetByIdAsync(_managed.Id, Arg.Any<CancellationToken>()).Returns(_managed);
        _households.GetByIdAsync(_household.Id, Arg.Any<CancellationToken>()).Returns(_household);
    }

    private RenameManagedMemberCommand Command(Guid personId, string subject = "auth|owner")
        => new(subject, _household.Id.Value, personId, "Adam");

    /// <summary>An owner renames a managed member and the change is committed.</summary>
    [Fact]
    public async Task Handle_WhenOwner_RenamesAndCommits()
    {
        await _sut.HandleAsync(Command(_managed.Id.Value), TestContext.Current.CancellationToken);

        _managed.DisplayName.ShouldBe("Adam");
        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>A managed person of another household cannot be renamed by id.</summary>
    [Fact]
    public async Task Handle_WhenPersonIsNotAMemberOfTheHousehold_Throws()
    {
        var stranger = Person.CreateManaged(PersonId.New(), "Stranger", null, TestClock.UtcNow);
        _persons.GetByIdAsync(stranger.Id, Arg.Any<CancellationToken>()).Returns(stranger);

        var error = await Should.ThrowAsync<HouseholdDomainException>(() =>
            _sut.HandleAsync(Command(stranger.Id.Value), TestContext.Current.CancellationToken));

        error.Code.ShouldBe(HouseholdErrorCodes.MemberNotFound);
        stranger.DisplayName.ShouldBe("Stranger");
        await _uow.DidNotReceive().CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>An adult may rename.</summary>
    [Fact]
    public async Task Handle_WhenCallerIsAdult_RenamesAndCommits()
    {
        AddCaller("auth|adult", HouseholdRole.Adult);

        await _sut.HandleAsync(Command(_managed.Id.Value, "auth|adult"), TestContext.Current.CancellationToken);

        _managed.DisplayName.ShouldBe("Adam");
        await _uow.Received(1).CommitAsync(Arg.Any<CancellationToken>());
    }

    /// <summary>A child and a guest are refused.</summary>
    /// <param name="role">The caller's role in the household.</param>
    [Theory]
    [InlineData(HouseholdRole.Child)]
    [InlineData(HouseholdRole.Guest)]
    public async Task Handle_WhenCallerIsChildOrGuest_Throws(HouseholdRole role)
    {
        AddCaller("auth|caller", role);

        var error = await Should.ThrowAsync<ForbiddenException>(() =>
            _sut.HandleAsync(Command(_managed.Id.Value, "auth|caller"), TestContext.Current.CancellationToken));

        error.Code.ShouldBe(HouseholdErrorCodes.OwnerOrAdultRequired);
        _managed.DisplayName.ShouldBe("Kiddo");
        await _uow.DidNotReceive().CommitAsync(Arg.Any<CancellationToken>());
    }

    private void AddCaller(string subject, HouseholdRole role)
    {
        var caller = Person.RegisterFromLogin(PersonId.New(), subject, "Caller", null, null, TestClock.UtcNow);
        _household.AddMember(caller.Id, role, TestClock.UtcNow);
        _persons.GetByAuthSubjectAsync(subject, Arg.Any<CancellationToken>()).Returns(caller);
    }
}
