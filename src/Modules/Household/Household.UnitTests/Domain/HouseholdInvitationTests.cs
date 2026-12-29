namespace Household.UnitTests.Domain;

using Household.Domain.Aggregates;
using Household.Domain.Events;
using Household.Domain.Exceptions;
using Household.Domain.ValueObjects;

/// <summary>Unit tests for <c>HouseholdInvitation</c> domain rules: in-memory only, no infrastructure and no mocks.</summary>
public sealed class HouseholdInvitationTests
{
    private static HouseholdInvitation NewInvitation(HouseholdRole role = HouseholdRole.Adult)
        => HouseholdInvitation.Create(
            HouseholdInvitationId.New(),
            HouseholdId.New(),
            PersonEmail.Create("invitee@example.com"),
            targetPersonId: null,
            role,
            PersonId.New(),
            TestClock.UtcNow);

    /// <summary><c>Create</c> is pending and expires in 30 days and raises created event.</summary>
    [Fact]
    public void Create_IsPending_ExpiresIn30Days_AndRaisesCreatedEvent()
    {
        var invitation = NewInvitation();

        invitation.IsPending.ShouldBeTrue();
        invitation.ExpiresAt.ShouldBe(invitation.CreatedAt.Add(HouseholdInvitation.Lifetime), tolerance: TimeSpan.FromSeconds(1));
        invitation.DomainEvents.ShouldHaveSingleItem().ShouldBeOfType<HouseholdInvitationCreatedDomainEvent>();
    }

    /// <summary>For owner role: <c>Create</c> throws.</summary>
    [Fact]
    public void Create_ForOwnerRole_Throws()
        => Should.Throw<HouseholdDomainException>(() => NewInvitation(HouseholdRole.Owner));

    /// <summary>When pending and fresh: <c>Accept</c> marks accepted.</summary>
    [Fact]
    public void Accept_WhenPendingAndFresh_MarksAccepted()
    {
        var invitation = NewInvitation();

        invitation.Accept(PersonId.New(), TestClock.UtcNow.AddMinutes(1));

        invitation.Status.ShouldBe(InvitationStatus.Accepted);
        invitation.ResolvedAt.ShouldNotBeNull();
    }

    /// <summary>When expired: <c>Accept</c> marks expired and throws.</summary>
    [Fact]
    public void Accept_WhenExpired_MarksExpired_AndThrows()
    {
        var invitation = NewInvitation();

        Should.Throw<HouseholdDomainException>(
            () => invitation.Accept(PersonId.New(), invitation.ExpiresAt.AddSeconds(1)));

        invitation.Status.ShouldBe(InvitationStatus.Expired);
    }

    /// <summary>When pending: <c>Revoke</c> marks revoked.</summary>
    [Fact]
    public void Revoke_WhenPending_MarksRevoked()
    {
        var invitation = NewInvitation();

        invitation.Revoke(TestClock.UtcNow.AddMinutes(1));

        invitation.Status.ShouldBe(InvitationStatus.Revoked);
    }

    /// <summary>After revoke: <c>Accept</c> throws.</summary>
    [Fact]
    public void Accept_AfterRevoke_Throws()
    {
        var invitation = NewInvitation();
        invitation.Revoke(TestClock.UtcNow.AddMinutes(1));

        Should.Throw<HouseholdDomainException>(() => invitation.Accept(PersonId.New(), TestClock.UtcNow.AddMinutes(1)));
    }

    /// <summary>When pending: <c>Decline</c> marks declined.</summary>
    [Fact]
    public void Decline_WhenPending_MarksDeclined()
    {
        var invitation = NewInvitation();

        invitation.Decline(TestClock.UtcNow.AddMinutes(1));

        invitation.Status.ShouldBe(InvitationStatus.Declined);
        invitation.ResolvedAt.ShouldNotBeNull();
    }

    /// <summary>After decline: <c>Accept</c> throws.</summary>
    [Fact]
    public void Accept_AfterDecline_Throws()
    {
        var invitation = NewInvitation();
        invitation.Decline(TestClock.UtcNow.AddMinutes(1));

        Should.Throw<HouseholdDomainException>(() => invitation.Accept(PersonId.New(), TestClock.UtcNow.AddMinutes(1)));
    }

    /// <summary>When already accepted: <c>Decline</c> throws.</summary>
    [Fact]
    public void Decline_AfterAccept_Throws()
    {
        var invitation = NewInvitation();
        invitation.Accept(PersonId.New(), TestClock.UtcNow.AddMinutes(1));

        Should.Throw<HouseholdDomainException>(() => invitation.Decline(TestClock.UtcNow.AddMinutes(1)));
    }

    /// <summary><c>Create</c> carries the nickname through for use when the invitation is accepted.</summary>
    [Fact]
    public void Create_WithNickname_CarriesItThrough()
    {
        var invitation = HouseholdInvitation.Create(
            HouseholdInvitationId.New(),
            HouseholdId.New(),
            PersonEmail.Create("invitee@example.com"),
            targetPersonId: null,
            HouseholdRole.Adult,
            PersonId.New(),
            TestClock.UtcNow,
            nickname: "Gram");

        invitation.Nickname.ShouldBe("Gram");
    }

    /// <summary>
    /// <c>Create</c> trims and caps an over-long nickname at 100 characters instead of writing raw
    /// input into the varchar(100) column. Regression for a 500 on <c>POST /members</c> with a
    /// 101-character nickname, since the invitation-issuing path skipped the normalisation
    /// <c>HouseholdMember.Create</c> already applied for the immediate-add path it replaced.
    /// </summary>
    [Fact]
    public void Create_WithAnOverLongNickname_TrimsAndCapsIt()
    {
        var overLong = new string('a', 150);

        var invitation = HouseholdInvitation.Create(
            HouseholdInvitationId.New(),
            HouseholdId.New(),
            PersonEmail.Create("invitee@example.com"),
            targetPersonId: null,
            HouseholdRole.Adult,
            PersonId.New(),
            TestClock.UtcNow,
            nickname: overLong);

        invitation.Nickname.ShouldBe(new string('a', 100));
    }

    /// <summary>Addressed only by target person, with no email: <c>Create</c> succeeds.</summary>
    [Fact]
    public void Create_WithTargetPersonAndNoEmail_Succeeds()
    {
        var target = PersonId.New();

        var invitation = HouseholdInvitation.Create(
            HouseholdInvitationId.New(),
            HouseholdId.New(),
            email: null,
            targetPersonId: target,
            HouseholdRole.Adult,
            PersonId.New(),
            TestClock.UtcNow);

        invitation.Email.ShouldBeNull();
        invitation.TargetPersonId.ShouldBe(target);
        invitation.IsPending.ShouldBeTrue();
    }

    /// <summary>Neither email nor target person given: <c>Create</c> throws.</summary>
    [Fact]
    public void Create_WithNeitherEmailNorTargetPerson_Throws()
        => Should.Throw<HouseholdDomainException>(() => HouseholdInvitation.Create(
            HouseholdInvitationId.New(),
            HouseholdId.New(),
            email: null,
            targetPersonId: null,
            HouseholdRole.Adult,
            PersonId.New(),
            TestClock.UtcNow));

    /// <summary><c>IsAddressedTo</c> matches by target person id even without a matching email.</summary>
    [Fact]
    public void IsAddressedTo_MatchesByTargetPersonId()
    {
        var target = PersonId.New();
        var invitation = HouseholdInvitation.Create(
            HouseholdInvitationId.New(),
            HouseholdId.New(),
            email: null,
            targetPersonId: target,
            HouseholdRole.Adult,
            PersonId.New(),
            TestClock.UtcNow);

        invitation.IsAddressedTo(target, email: null).ShouldBeTrue();
        invitation.IsAddressedTo(PersonId.New(), email: null).ShouldBeFalse();
    }

    /// <summary>
    /// When targeted at a specific person, a different person who merely shares that email must not
    /// match — <c>PersonEmail</c> is not a unique key, so email must never bypass an authoritative
    /// <c>TargetPersonId</c>. Regression for a bug where a second account sharing the invitee's email
    /// could accept (or decline) an invitation meant for someone else.
    /// </summary>
    [Fact]
    public void IsAddressedTo_WhenTargetedAtAPerson_IgnoresADifferentPersonWithTheSameEmail()
    {
        var target = PersonId.New();
        var sharedEmail = PersonEmail.Create("shared@example.com");
        var invitation = HouseholdInvitation.Create(
            HouseholdInvitationId.New(),
            HouseholdId.New(),
            sharedEmail,
            targetPersonId: target,
            HouseholdRole.Adult,
            PersonId.New(),
            TestClock.UtcNow);

        var impersonator = PersonId.New();

        invitation.IsAddressedTo(impersonator, sharedEmail).ShouldBeFalse();
        invitation.IsAddressedTo(target, email: null).ShouldBeTrue();
    }

    /// <summary><c>IsAddressedTo</c> matches by email when there is no target person.</summary>
    [Fact]
    public void IsAddressedTo_MatchesByEmail_WhenNoTargetPerson()
    {
        var invitation = NewInvitation();
        var matchingEmail = PersonEmail.Create("invitee@example.com");
        var otherEmail = PersonEmail.Create("someone-else@example.com");

        invitation.IsAddressedTo(PersonId.New(), matchingEmail).ShouldBeTrue();
        invitation.IsAddressedTo(PersonId.New(), otherEmail).ShouldBeFalse();
        invitation.IsAddressedTo(PersonId.New(), email: null).ShouldBeFalse();
    }

    /// <summary>An invitation that names a person follows their login; one that names only an address needs no change.</summary>
    [Fact]
    public void FollowInviteeTo_ChangesOnlyANamedPerson()
    {
        var profile = PersonId.New();
        var named = HouseholdInvitation.Create(
            HouseholdInvitationId.New(), HouseholdId.New(), email: null, targetPersonId: PersonId.New(),
            HouseholdRole.Adult, PersonId.New(), TestClock.UtcNow);
        var byEmail = NewInvitation();

        named.FollowInviteeTo(profile);
        byEmail.FollowInviteeTo(profile);

        named.TargetPersonId.ShouldBe(profile);
        byEmail.TargetPersonId.ShouldBeNull();
    }

    /// <summary>A resolved invitation keeps naming the person who answered it.</summary>
    [Fact]
    public void FollowInviteeTo_WhenResolved_Throws()
    {
        var invitation = NewInvitation();
        invitation.Revoke(TestClock.UtcNow);

        Should.Throw<HouseholdDomainException>(() => invitation.FollowInviteeTo(PersonId.New()))
            .Code.ShouldBe(HouseholdErrorCodes.InvitationResolved);
    }

    /// <summary>Accepting names who accepted, because an invitation by address does not know the person.</summary>
    [Fact]
    public void Accept_RaisesAcceptedEvent_WithBothPeople()
    {
        var invitation = NewInvitation();
        invitation.ClearDomainEvents();
        var invitee = PersonId.New();

        invitation.Accept(invitee, TestClock.UtcNow.AddMinutes(1));

        invitation.DomainEvents.ShouldHaveSingleItem().ShouldBe(new HouseholdInvitationAcceptedDomainEvent(
            invitation.Id, invitation.HouseholdId, invitation.InvitedByPersonId, invitee));
    }

    /// <summary>Declining raises its event with the invited address.</summary>
    [Fact]
    public void Decline_RaisesDeclinedEvent_WithTheAddress()
    {
        var invitation = NewInvitation();
        invitation.ClearDomainEvents();

        invitation.Decline(TestClock.UtcNow.AddMinutes(1));

        invitation.DomainEvents.ShouldHaveSingleItem().ShouldBe(new HouseholdInvitationDeclinedDomainEvent(
            invitation.Id, invitation.HouseholdId, invitation.InvitedByPersonId, "invitee@example.com", TargetPersonId: null));
    }

    /// <summary>An invitation that ends without an answer raises nothing: accepted too late, or revoked.</summary>
    [Fact]
    public void AcceptTooLate_OrRevoke_RaisesNoEvent()
    {
        var expired = NewInvitation();
        expired.ClearDomainEvents();
        var revoked = NewInvitation();
        revoked.ClearDomainEvents();

        Should.Throw<HouseholdDomainException>(() => expired.Accept(PersonId.New(), expired.ExpiresAt));
        revoked.Revoke(TestClock.UtcNow.AddMinutes(1));

        expired.DomainEvents.ShouldBeEmpty();
        revoked.DomainEvents.ShouldBeEmpty();
    }
}
