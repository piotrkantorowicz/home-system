namespace Household.UnitTests.Domain;

using global::Household.Domain.Aggregates;
using global::Household.Domain.Events;
using global::Household.Domain.Exceptions;
using global::Household.Domain.ValueObjects;

/// <summary>Unit tests for <c>Person</c> domain rules: in-memory only, no infrastructure and no mocks.</summary>
public sealed class PersonTests
{
    /// <summary><c>RegisterFromLogin</c> sets linked profile and raises registered event.</summary>
    [Fact]
    public void RegisterFromLogin_SetsLinkedProfile_AndRaisesRegisteredEvent()
    {
        var person = Person.RegisterFromLogin(
            PersonId.New(), "auth|123", "Ada Lovelace", PersonEmail.Create("ADA@example.com"), " https://img/a.png ", TestClock.UtcNow);

        person.AuthSubject.ShouldBe("auth|123");
        person.IsLinked.ShouldBeTrue();
        person.IsManaged.ShouldBeFalse();
        person.DisplayName.ShouldBe("Ada Lovelace");
        person.Email!.Value.ShouldBe("ada@example.com");
        person.AvatarUrl.ShouldBe("https://img/a.png");
        person.DomainEvents.ShouldHaveSingleItem().ShouldBeOfType<PersonRegisteredDomainEvent>();
    }

    /// <summary>With blank display name: <c>RegisterFromLogin</c> falls back to subject.</summary>
    [Fact]
    public void RegisterFromLogin_WithBlankDisplayName_FallsBackToSubject()
    {
        var person = Person.RegisterFromLogin(PersonId.New(), "auth|123", "   ", null, null, TestClock.UtcNow);

        person.DisplayName.ShouldBe("auth|123");
    }

    /// <summary><c>CreateManaged</c> is unlinked and managed.</summary>
    [Fact]
    public void CreateManaged_IsUnlinkedAndManaged()
    {
        var person = Person.CreateManaged(PersonId.New(), "Adam", null, TestClock.UtcNow);

        person.AuthSubject.ShouldBeNull();
        person.IsLinked.ShouldBeFalse();
        person.IsManaged.ShouldBeTrue();
    }

    /// <summary>With no name: <c>CreateManaged</c> throws.</summary>
    [Fact]
    public void CreateManaged_WithNoName_Throws()
        => Should.Throw<HouseholdDomainException>(() => Person.CreateManaged(PersonId.New(), " ", null, TestClock.UtcNow));

    /// <summary>When nothing changed: <c>RefreshProfile</c> does not stamp updated at.</summary>
    [Fact]
    public void RefreshProfile_WhenNothingChanged_DoesNotStampUpdatedAt()
    {
        var person = Person.RegisterFromLogin(
            PersonId.New(), "s", "Name", PersonEmail.Create("a@b.com"), "u", TestClock.UtcNow);

        person.RefreshProfile("Name", PersonEmail.Create("a@b.com"), "u", TestClock.UtcNow);

        person.UpdatedAt.ShouldBeNull();
    }

    /// <summary>When changed: <c>RefreshProfile</c> updates and stamps updated at.</summary>
    [Fact]
    public void RefreshProfile_WhenChanged_UpdatesAndStampsUpdatedAt()
    {
        var person = Person.RegisterFromLogin(PersonId.New(), "s", "Old", null, null, TestClock.UtcNow);

        person.RefreshProfile("New", PersonEmail.Create("a@b.com"), null, TestClock.UtcNow);

        person.DisplayName.ShouldBe("New");
        person.Email!.Value.ShouldBe("a@b.com");
        person.UpdatedAt.ShouldNotBeNull();
    }

    /// <summary>On managed person: <c>LinkAuthSubject</c> links and raises event.</summary>
    [Fact]
    public void LinkAuthSubject_OnManagedPerson_LinksAndRaisesEvent()
    {
        var person = Person.CreateManaged(PersonId.New(), "Adam", PersonEmail.Create("adam@b.com"), TestClock.UtcNow);
        person.ClearDomainEvents();

        person.LinkAuthSubject("auth|adam", TestClock.UtcNow);

        person.AuthSubject.ShouldBe("auth|adam");
        person.IsManaged.ShouldBeFalse();
        person.IsLinked.ShouldBeTrue();
        person.DomainEvents.ShouldHaveSingleItem().ShouldBeOfType<PersonLinkedToAccountDomainEvent>();
    }

    /// <summary>On already linked person: <c>LinkAuthSubject</c> throws.</summary>
    [Fact]
    public void LinkAuthSubject_OnAlreadyLinkedPerson_Throws()
    {
        var person = Person.RegisterFromLogin(PersonId.New(), "auth|1", "N", null, null, TestClock.UtcNow);

        Should.Throw<HouseholdDomainException>(() => person.LinkAuthSubject("auth|2", TestClock.UtcNow))
            .Message.ShouldContain("already linked");
    }

    /// <summary>On managed person: mark pending account link sets the match email.</summary>
    [Fact]
    public void MarkPendingAccountLink_OnManagedPerson_SetsTheMatchEmail()
    {
        var person = Person.CreateManaged(PersonId.New(), "Kiddo", null, TestClock.UtcNow);

        person.MarkPendingAccountLink(PersonEmail.Create("kiddo@b.com"), TestClock.UtcNow);

        person.Email!.Value.ShouldBe("kiddo@b.com");
        person.IsManaged.ShouldBeTrue();
        person.UpdatedAt.ShouldNotBeNull();
    }

    /// <summary>On linked person: mark pending account link throws.</summary>
    [Fact]
    public void MarkPendingAccountLink_OnLinkedPerson_Throws()
    {
        var person = Person.RegisterFromLogin(PersonId.New(), "auth|1", "N", null, null, TestClock.UtcNow);

        Should.Throw<HouseholdDomainException>(
            () => person.MarkPendingAccountLink(PersonEmail.Create("n@b.com"), TestClock.UtcNow))
            .Message.ShouldContain("Only a managed person");
    }

    /// <summary>Cancelling the link of a managed person drops the match email.</summary>
    [Fact]
    public void CancelPendingAccountLink_OnManagedPerson_DropsTheMatchEmail()
    {
        var person = Person.CreateManaged(PersonId.New(), "Kiddo", PersonEmail.Create("kiddo@b.com"), TestClock.UtcNow);

        person.CancelPendingAccountLink(TestClock.UtcNow);

        person.Email.ShouldBeNull();
        person.UpdatedAt.ShouldBe(TestClock.UtcNow);
    }

    /// <summary>The email of a person with an account comes from that account and stays.</summary>
    [Fact]
    public void CancelPendingAccountLink_OnLinkedPerson_KeepsTheEmail()
    {
        var person = Person.RegisterFromLogin(PersonId.New(), "auth|1", "N", PersonEmail.Create("n@b.com"), null, TestClock.UtcNow);

        person.CancelPendingAccountLink(TestClock.UtcNow);

        person.Email!.Value.ShouldBe("n@b.com");
        person.UpdatedAt.ShouldBeNull();
    }

    /// <summary><c>Rename</c> trims the new name and stamps updated at.</summary>
    [Fact]
    public void Rename_WhenManaged_TrimsAndStampsUpdatedAt()
    {
        var person = Person.CreateManaged(PersonId.New(), "Adm", null, TestClock.UtcNow);

        person.Rename("  Adam  ", TestClock.UtcNow);

        person.DisplayName.ShouldBe("Adam");
        person.UpdatedAt.ShouldBe(TestClock.UtcNow);
    }

    /// <summary>With the same name: <c>Rename</c> does not stamp updated at.</summary>
    [Fact]
    public void Rename_WhenUnchanged_DoesNotStampUpdatedAt()
    {
        var person = Person.CreateManaged(PersonId.New(), "Adam", null, TestClock.UtcNow);

        person.Rename("Adam ", TestClock.UtcNow);

        person.UpdatedAt.ShouldBeNull();
    }

    /// <summary>With a blank name: <c>Rename</c> throws and keeps the old name.</summary>
    [Fact]
    public void Rename_WhenBlank_Throws()
    {
        var person = Person.CreateManaged(PersonId.New(), "Adam", null, TestClock.UtcNow);

        Should.Throw<HouseholdDomainException>(() => person.Rename("  ", TestClock.UtcNow));

        person.DisplayName.ShouldBe("Adam");
    }

    /// <summary>A person with a login keeps the name their account gives them.</summary>
    [Fact]
    public void Rename_WhenNotManaged_Throws()
    {
        var person = Person.RegisterFromLogin(PersonId.New(), "s", "Name", null, null, TestClock.UtcNow);

        Should.Throw<HouseholdDomainException>(() => person.Rename("Other", TestClock.UtcNow));

        person.DisplayName.ShouldBe("Name");
    }
}
