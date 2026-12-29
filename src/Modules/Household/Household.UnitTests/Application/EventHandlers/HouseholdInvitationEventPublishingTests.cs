namespace Household.UnitTests.Application.EventHandlers;

using Household.Application.Common;
using Household.Application.EventHandlers;
using Household.Contracts.Events;
using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.Events;
using Household.Domain.ValueObjects;
using Shared.Abstractions.Messaging;
using HouseholdAggregate = Household.Domain.Aggregates.Household;

/// <summary>Unit tests for the handlers that publish invitation events: storage and the bus are substituted with NSubstitute.</summary>
public sealed class HouseholdInvitationEventPublishingTests
{
    private readonly IIntegrationEventBus _bus = Substitute.For<IIntegrationEventBus>();
    private readonly IPersonRepository _persons = Substitute.For<IPersonRepository>();
    private readonly IHouseholdRepository _households = Substitute.For<IHouseholdRepository>();
    private readonly MessageRecipientResolver _recipients;

    private readonly Person _owner = Person.RegisterFromLogin(PersonId.New(), "auth|owner", "Ann", null, null, TestClock.UtcNow);
    private readonly Person _invitee = Person.RegisterFromLogin(PersonId.New(), "auth|invitee", "Ben", null, null, TestClock.UtcNow);
    private readonly Person _managed = Person.CreateManaged(PersonId.New(), "Cat", null, TestClock.UtcNow);
    private readonly HouseholdAggregate _household;

    /// <summary>Stores an owner with a household, an account outside it and a managed person.</summary>
    public HouseholdInvitationEventPublishingTests()
    {
        _recipients = new MessageRecipientResolver(_persons, Substitute.For<IUserPreferencesRepository>());
        _household = HouseholdAggregate.Create(HouseholdId.New(), "Oak Street", _owner.Id, TestClock.UtcNow);
        _households.GetByIdAsync(_household.Id, Arg.Any<CancellationToken>()).Returns(_household);
        foreach (var person in new[] { _owner, _invitee, _managed })
            _persons.GetByIdAsync(person.Id, Arg.Any<CancellationToken>()).Returns(person);
    }

    /// <summary>A managed person has no login, so nobody would read the message.</summary>
    [Fact]
    public async Task Created_ForAManagedPerson_PublishesNothing()
    {
        await CreatedAsync(_managed.Id);

        _bus.ReceivedCalls().ShouldBeEmpty();
    }

    /// <summary>An account that has chosen no language gets English.</summary>
    [Fact]
    public async Task Created_WithoutAChosenLanguage_PublishesInEnglish()
    {
        await CreatedAsync(_invitee.Id);

        await _bus.Received(1).PublishAsync(
            Arg.Is<HouseholdInvitationReceivedIntegrationEvent>(e =>
                e.UserId == "auth|invitee" && e.Locale == "en" && e.InvitedByName == "Ann" && e.HouseholdName == "Oak Street"),
            Arg.Any<CancellationToken>());
    }

    /// <summary>An invitation without an address is named by the person it was for.</summary>
    [Fact]
    public async Task Declined_WithoutAnAddress_NamesThePerson()
    {
        var sut = new HouseholdInvitationDeclinedDomainEventHandler(_recipients, _households, _persons, _bus, TestClock.Create());

        await sut.HandleAsync(
            new HouseholdInvitationDeclinedDomainEvent(HouseholdInvitationId.New(), _household.Id, _owner.Id, null, _invitee.Id),
            TestContext.Current.CancellationToken);

        await _bus.Received(1).PublishAsync(
            Arg.Is<HouseholdInvitationDeclinedIntegrationEvent>(e => e.UserId == "auth|owner" && e.InviteeName == "Ben"),
            Arg.Any<CancellationToken>());
    }

    /// <summary>An invitation outlives its household when that is deleted; answering it then tells nobody and does not fail.</summary>
    [Fact]
    public async Task Declined_WhenTheHouseholdIsGone_PublishesNothing()
    {
        var sut = new HouseholdInvitationDeclinedDomainEventHandler(_recipients, _households, _persons, _bus, TestClock.Create());

        await sut.HandleAsync(
            new HouseholdInvitationDeclinedDomainEvent(HouseholdInvitationId.New(), HouseholdId.New(), _owner.Id, "ben@example.com", null),
            TestContext.Current.CancellationToken);

        _bus.ReceivedCalls().ShouldBeEmpty();
    }

    private Task CreatedAsync(PersonId target)
        => new HouseholdInvitationCreatedDomainEventHandler(_recipients, _households, _persons, _bus, TestClock.Create())
            .HandleAsync(
                new HouseholdInvitationCreatedDomainEvent(
                    HouseholdInvitationId.New(), _household.Id, null, target, HouseholdRole.Adult, _owner.Id),
                TestContext.Current.CancellationToken);
}
