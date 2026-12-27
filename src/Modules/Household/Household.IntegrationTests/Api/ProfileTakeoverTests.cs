namespace Household.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Household.Domain.ValueObjects;
using Household.Infrastructure.Persistence;
using Household.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// #1241 — somebody who signed in before the owner entered their address takes over the managed profile once they accept.
/// </summary>
public sealed class ProfileTakeoverTests : IClassFixture<HouseholdDatabaseFixture>, IDisposable
{
    private const string Requests = "/api/persons/me/takeover-requests";

    private readonly HouseholdApiFactory _factory;
    private readonly string _connectionString;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public ProfileTakeoverTests(HouseholdDatabaseFixture fixture)
    {
        _connectionString = fixture.ConnectionString;
        _factory = new HouseholdApiFactory(_connectionString);
    }

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Nothing changes until the person accepts; then the login gets the profile with its id and role.</summary>
    [Fact]
    public async Task Accept_GivesTheLoginTheManagedProfile()
    {
        var s = await SetUpAsync();
        (await ConvertAsync(s)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await PersonIdAsync(s.Early)).ShouldBe(s.EarlyId);
        var waiting = await KidAsync(s);
        waiting.IsManaged.ShouldBeTrue();
        waiting.PendingEmail.ShouldBe(s.Email);
        waiting.AwaitsAcceptance.ShouldBeTrue();
        (await RequestsAsync(s.Early)).ShouldHaveSingleItem().ShouldBe(new RequestBody(s.KidId, "Kiddo", "Takeover House", "Child"));

        (await AcceptAsync(s.Early, s.KidId)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await PersonIdAsync(s.Early)).ShouldBe(s.KidId);
        var kid = await KidAsync(s);
        kid.ShouldBe(new MemberBody(s.KidId, "Early Bird", "Child", IsManaged: false, PendingEmail: null, AwaitsAcceptance: false));
        (await s.Early.GetAsync("/api/households/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await RequestsAsync(s.Early)).ShouldBeEmpty();
        await using var db = Db();
        var left = await db.Persons.SingleAsync(p => p.Id == PersonId.From(s.EarlyId), Ct);
        left.AuthSubject.ShouldBeNull();
        left.Email.ShouldBeNull();
        left.DisplayName.ShouldBe("Moved account");
    }

    /// <summary>While one account is asked, a new login with the same address gets a profile of its own and cannot accept.</summary>
    [Fact]
    public async Task SecondLoginWithTheSameEmail_NeverGetsTheProfile()
    {
        var s = await SetUpAsync();
        (await ConvertAsync(s)).EnsureSuccessStatusCode();

        var second = Client(s.Email);

        (await PersonIdAsync(second)).ShouldNotBe(s.KidId);
        (await RequestsAsync(second)).ShouldBeEmpty();
        (await CodeAsync(await AcceptAsync(second, s.KidId), HttpStatusCode.NotFound)).ShouldBe("household.takeover_request_not_found");
        (await AcceptAsync(s.Early, s.KidId)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>After a refusal the address is forgotten, so no later login gets the profile unasked. The owner may ask again.</summary>
    [Fact]
    public async Task Decline_FreesTheAddress_AndTheOwnerCanAskAgain()
    {
        var s = await SetUpAsync();
        (await ConvertAsync(s)).EnsureSuccessStatusCode();

        (await s.Early.PostAsync($"{Requests}/{s.KidId}/decline", null, Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var kid = await KidAsync(s);
        kid.PendingEmail.ShouldBeNull();
        kid.AwaitsAcceptance.ShouldBeFalse();
        (await CodeAsync(await AcceptAsync(s.Early, s.KidId), HttpStatusCode.NotFound)).ShouldBe("household.takeover_request_not_found");
        (await ConvertAsync(s)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await RequestsAsync(s.Early)).Count.ShouldBe(1);
        (await s.Early.PostAsync($"{Requests}/{s.KidId}/decline", null, Ct)).EnsureSuccessStatusCode();
        (await PersonIdAsync(Client(s.Email))).ShouldNotBe(s.KidId);
    }

    /// <summary>When the owner enters another address, or removes the member, the earlier account can no longer accept.</summary>
    /// <param name="remove">Whether the member is removed, instead of getting another address.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Accept_AfterTheOwnerWithdrewTheRequest_IsRefused(bool remove)
    {
        var s = await SetUpAsync();
        (await ConvertAsync(s)).EnsureSuccessStatusCode();
        (await (remove
            ? s.Owner.DeleteAsync($"/api/households/{s.HouseholdId}/members/{s.KidId}", Ct)
            : ConvertAsync(s, NewEmail()))).EnsureSuccessStatusCode();

        (await RequestsAsync(s.Early)).ShouldBeEmpty();
        (await CodeAsync(await AcceptAsync(s.Early, s.KidId), HttpStatusCode.NotFound)).ShouldBe("household.takeover_request_not_found");
        (await PersonIdAsync(s.Early)).ShouldBe(s.EarlyId);
    }

    /// <summary>An account in a household cannot be asked, nor one that left it: its meals and logs would be cut off.</summary>
    /// <param name="leave">Whether the household is gone again.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ConvertToAccount_WithAnAccountThatHasBeenInAHousehold_IsRefused(bool leave)
    {
        var s = await SetUpAsync();
        await CreateHouseholdAsync(s.Early);
        if (leave)
            (await s.Early.DeleteAsync($"/api/households/{(await HouseholdAsync(s.Early)).Id}", Ct)).EnsureSuccessStatusCode();

        (await CodeAsync(await ConvertAsync(s), HttpStatusCode.UnprocessableEntity)).ShouldBe("household.account_cannot_take_over");

        (await KidAsync(s)).PendingEmail.ShouldBeNull();
    }

    /// <summary>Joining a household first, by creating one or by an invitation, ends the request on both sides.</summary>
    /// <param name="byInvitation">Whether the account accepts an invitation, instead of creating a household.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Accept_AfterTheAccountJoinedAHousehold_IsRefused(bool byInvitation)
    {
        var s = await SetUpAsync();
        (await ConvertAsync(s)).EnsureSuccessStatusCode();
        if (byInvitation)
        {
            // The address leads to the account, not to the managed member that waits for it.
            var invite = await s.Owner.PostAsJsonAsync($"/api/households/{s.HouseholdId}/invitations", new { email = s.Email, role = "Adult" }, Ct);
            invite.EnsureSuccessStatusCode();
            var id = (await invite.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;
            (await s.Early.PostAsync($"/api/households/invitations/{id}/accept", null, Ct)).EnsureSuccessStatusCode();
        }
        else
        {
            await CreateHouseholdAsync(s.Early);
        }

        (await CodeAsync(await AcceptAsync(s.Early, s.KidId), HttpStatusCode.UnprocessableEntity)).ShouldBe("household.already_in_household");
        (await PersonIdAsync(s.Early)).ShouldBe(s.EarlyId);
        (await KidAsync(s)).PendingEmail.ShouldBeNull();
    }

    /// <summary>
    /// Accepting while the account gets a household of its own: both wait for the same lock, so the second one sees what the
    /// first did. Otherwise the login could move away from a person who has just become an owner.
    /// </summary>
    /// <param name="byInvitation">Whether the account accepts an invitation, instead of creating a household.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Accept_WhileTheAccountJoinsAHousehold_LetsOnlyOneThrough(bool byInvitation)
    {
        var s = await SetUpAsync();
        (await ConvertAsync(s)).EnsureSuccessStatusCode();
        var other = Client(NewEmail(), "Other Owner");
        await PersonIdAsync(other);
        await CreateHouseholdAsync(other, "Other House");
        var invite = await other.PostAsJsonAsync($"/api/households/{(await HouseholdAsync(other)).Id}/invitations", new { email = s.Email, role = "Adult" }, Ct);
        var invitationId = (await invite.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;

        await using var db = Db();
        var subject = (await db.Persons.SingleAsync(p => p.Id == PersonId.From(s.EarlyId), Ct)).AuthSubject;
        await using var hold = await db.Database.BeginTransactionAsync(Ct);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({subject}, 0))", Ct);
        var accept = AcceptAsync(s.Early, s.KidId);
        var join = byInvitation
            ? s.Early.PostAsync($"/api/households/invitations/{invitationId}/accept", null, Ct)
            : s.Early.PostAsJsonAsync("/api/households", new { name = "Other House" }, Ct);
        await WaitForBlockedRequestsAsync(db, 2);
        await hold.RollbackAsync(Ct);
        var results = await Task.WhenAll(accept, join);

        results.Count(r => r.IsSuccessStatusCode).ShouldBe(1);
        var accepted = results[0].IsSuccessStatusCode;
        (await PersonIdAsync(s.Early)).ShouldBe(accepted ? s.KidId : s.EarlyId);
        (await HouseholdAsync(s.Early)).Name.ShouldBe(accepted ? "Takeover House" : "Other House");
    }

    /// <summary>
    /// The owner enters another address while the first account accepts. Whoever is saved first wins, and the other one is
    /// told so: the profile never goes to an account that the last saved request does not name.
    /// </summary>
    /// <param name="ownerFirst">Whether the owner's change is saved first.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Accept_WhileTheOwnerChangesTheAddress_LetsOnlyTheFirstThrough(bool ownerFirst)
    {
        var s = await SetUpAsync();
        (await ConvertAsync(s)).EnsureSuccessStatusCode();
        var newEmail = NewEmail();
        Task<HttpResponseMessage> Convert() => ConvertAsync(s, newEmail);
        Task<HttpResponseMessage> Accept() => AcceptAsync(s.Early, s.KidId);

        var (first, second) = await RaceOnTheProfileAsync(s.KidId, ownerFirst ? Convert : Accept, ownerFirst ? Accept : Convert);

        first.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await CodeAsync(second, HttpStatusCode.UnprocessableEntity)).ShouldBe("household.changed_meanwhile");
        (await PersonIdAsync(s.Early)).ShouldBe(ownerFirst ? s.EarlyId : s.KidId);
        var kid = await KidAsync(s);
        kid.IsManaged.ShouldBe(ownerFirst);
        kid.PendingEmail.ShouldBe(ownerFirst ? newEmail : null);
    }

    /// <summary>
    /// Accepting an invitation withdraws the request, so it can lose to the owner's change of the profile. The invitation
    /// is still open then, and the answer must not say that it was resolved.
    /// </summary>
    [Fact]
    public async Task AcceptInvitation_WhileTheOwnerChangesTheAddress_CanBeTriedAgain()
    {
        var s = await SetUpAsync();
        var invitationId = await InviteAsync(s.Owner, s.HouseholdId, s.Email);
        (await ConvertAsync(s)).EnsureSuccessStatusCode();
        Task<HttpResponseMessage> Join() => s.Early.PostAsync($"/api/households/invitations/{invitationId}/accept", null, Ct);

        var (convert, join) = await RaceOnTheProfileAsync(s.KidId, () => ConvertAsync(s, NewEmail()), Join);

        convert.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await CodeAsync(join, HttpStatusCode.UnprocessableEntity)).ShouldBe("household.changed_meanwhile");
        (await Join()).IsSuccessStatusCode.ShouldBeTrue();
    }

    /// <summary>Accepting a profile settles invitations, so it can lose to an owner who revokes one. The request still waits.</summary>
    [Fact]
    public async Task Accept_WhileAnInvitationIsRevoked_CanBeTriedAgain()
    {
        var s = await SetUpAsync();
        var invitationId = await InviteAsync(s.Owner, s.HouseholdId, s.Email);
        (await ConvertAsync(s)).EnsureSuccessStatusCode();

        var (revoke, accept) = await RaceAsync(
            db => db.Database.ExecuteSqlAsync($"SELECT 1 FROM household_invitations WHERE id = {invitationId} FOR UPDATE", Ct),
            () => s.Owner.DeleteAsync($"/api/households/{s.HouseholdId}/invitations/{invitationId}", Ct),
            () => AcceptAsync(s.Early, s.KidId));

        revoke.IsSuccessStatusCode.ShouldBeTrue();
        (await CodeAsync(accept, HttpStatusCode.UnprocessableEntity)).ShouldBe("household.changed_meanwhile");
        (await AcceptAsync(s.Early, s.KidId)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>A first sign-in that loses the profile to an owner's change still works, with a profile of its own.</summary>
    [Fact]
    public async Task FirstSignIn_WhileTheOwnerChangesTheAddress_StillWorks()
    {
        var s = await SetUpAsync();
        var email = NewEmail();
        var newcomer = Client(email, "Newcomer");
        (await ConvertAsync(s, email)).EnsureSuccessStatusCode();

        var (convert, sync) = await RaceOnTheProfileAsync(
            s.KidId, () => ConvertAsync(s, NewEmail()), () => newcomer.PostAsync("/api/persons/me/sync", null, Ct));

        convert.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        sync.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await sync.Content.ReadFromJsonAsync<SyncBody>(Ct))!.PersonId.ShouldNotBe(s.KidId);
        (await KidAsync(s)).IsManaged.ShouldBeTrue();
    }

    /// <summary>A sign-in that runs next to the accept does not give the address back to the person left behind.</summary>
    [Fact]
    public async Task SignIn_WhileAccepting_GetsTheProfile()
    {
        var s = await SetUpAsync();
        (await ConvertAsync(s)).EnsureSuccessStatusCode();

        var (accept, sync) = await RaceOnTheAccountAsync(
            s.EarlyId, () => AcceptAsync(s.Early, s.KidId), () => s.Early.PostAsync("/api/persons/me/sync", null, Ct));

        accept.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await sync.Content.ReadFromJsonAsync<SyncBody>(Ct))!.PersonId.ShouldBe(s.KidId);
        await using var db = Db();
        (await db.Persons.SingleAsync(p => p.Id == PersonId.From(s.EarlyId), Ct)).Email.ShouldBeNull();
    }

    /// <summary>In either order the owner does not end up waiting for an account that has a household.</summary>
    /// <param name="ownerFirst">Whether the owner's request comes first.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ConvertToAccount_WhileTheAccountCreatesAHousehold_LeavesNoRequestWaiting(bool ownerFirst)
    {
        var s = await SetUpAsync();
        Task<HttpResponseMessage> Convert() => ConvertAsync(s);
        Task<HttpResponseMessage> Create() => s.Early.PostAsJsonAsync("/api/households", new { name = "Own House" }, Ct);

        var (first, second) = await RaceOnTheAccountAsync(s.EarlyId, ownerFirst ? Convert : Create, ownerFirst ? Create : Convert);

        first.IsSuccessStatusCode.ShouldBeTrue();
        if (ownerFirst)
            second.IsSuccessStatusCode.ShouldBeTrue();
        else
            (await CodeAsync(second, HttpStatusCode.UnprocessableEntity)).ShouldBe("household.account_cannot_take_over");
        var kid = await KidAsync(s);
        kid.AwaitsAcceptance.ShouldBeFalse();
        kid.PendingEmail.ShouldBeNull();
    }

    /// <summary>
    /// The household's own invitation is settled, whether it was sent before or after the first sign-in. One from another
    /// household moves along with the login.
    /// </summary>
    /// <param name="invitedBeforeSignIn">Whether the invitation names only the address, because nobody had it yet.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Accept_SettlesTheInvitationsOfTheAccount(bool invitedBeforeSignIn)
    {
        var s = await SetUpAsync(inviteBeforeSignIn: invitedBeforeSignIn);
        if (!invitedBeforeSignIn)
            await InviteAsync(s.Owner, s.HouseholdId, s.Email);
        var other = Client(NewEmail(), "Other Owner");
        await PersonIdAsync(other);
        await CreateHouseholdAsync(other, "Other House");
        var otherInvitation = await InviteAsync(other, (await HouseholdAsync(other)).Id, s.Email);
        (await ConvertAsync(s)).EnsureSuccessStatusCode();

        (await AcceptAsync(s.Early, s.KidId)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await s.Owner.GetFromJsonAsync<List<ListedInvitationBody>>($"/api/households/{s.HouseholdId}/invitations", Ct))!.ShouldBeEmpty();
        (await s.Early.GetFromJsonAsync<List<ListedInvitationBody>>("/api/households/invitations/mine", Ct))!
            .ShouldHaveSingleItem().Id.ShouldBe(otherInvitation);
        (await s.Owner.DeleteAsync($"/api/households/{s.HouseholdId}/members/{s.KidId}", Ct)).EnsureSuccessStatusCode();
        await InviteAsync(s.Owner, s.HouseholdId, s.Email);
    }

    /// <summary>Two owners can have asked one account, when its address changed in between. Accepting one ends the other.</summary>
    [Fact]
    public async Task Accept_WithdrawsTheOtherRequests()
    {
        var first = await SetUpAsync();
        (await ConvertAsync(first)).EnsureSuccessStatusCode();
        var second = await SetUpAsync();
        var newEmail = NewEmail();
        var account = _factory.CreateClientFor(await SubjectAsync(first.EarlyId), email: newEmail, name: "Early Bird");
        (await PersonIdAsync(account)).ShouldBe(first.EarlyId);
        (await ConvertAsync(second, newEmail)).EnsureSuccessStatusCode();
        (await RequestsAsync(account)).Count.ShouldBe(2);

        (await AcceptAsync(account, second.KidId)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var kid = await KidAsync(first);
        kid.PendingEmail.ShouldBeNull();
        kid.AwaitsAcceptance.ShouldBeFalse();
    }

    /// <summary>Only owners learn that an account with the address exists.</summary>
    [Fact]
    public async Task AwaitsAcceptance_IsShownToOwnersOnly()
    {
        var s = await SetUpAsync();
        (await ConvertAsync(s)).EnsureSuccessStatusCode();
        var email = NewEmail();
        var adult = Client(email);
        await PersonIdAsync(adult);
        var invite = await s.Owner.PostAsJsonAsync($"/api/households/{s.HouseholdId}/invitations", new { email, role = "Adult" }, Ct);
        var id = (await invite.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;
        (await adult.PostAsync($"/api/households/invitations/{id}/accept", null, Ct)).EnsureSuccessStatusCode();

        (await HouseholdAsync(adult)).Members.ShouldAllBe(m => !m.AwaitsAcceptance && m.PendingEmail == null);
    }

    /// <summary>Nobody knows whether an account from before the migration was in a household, so all count as if they were.</summary>
    [Fact]
    public async Task Migration_CountsEveryExistingPersonAsAFormerMember()
    {
        await using var db = Db();
        await db.Database.ExecuteSqlRawAsync("CREATE DATABASE before_takeover", Ct);
        var connection = new Npgsql.NpgsqlConnectionStringBuilder(_connectionString) { Database = "before_takeover" }.ConnectionString;
        await using var old = new HouseholdDbContext(new DbContextOptionsBuilder<HouseholdDbContext>().UseNpgsql(connection).Options);
        await old.Database.MigrateAsync("AddOutboxTraceParent", Ct);
        await old.Database.ExecuteSqlRawAsync(
            "INSERT INTO persons (id, auth_subject, display_name, is_managed, created_at) VALUES (gen_random_uuid(), 'auth|old', 'Old', false, now())", Ct);

        await old.Database.MigrateAsync(Ct);

        (await old.Persons.SingleAsync(Ct)).HasJoinedHousehold.ShouldBeTrue();
    }

    private HouseholdDbContext Db()
        => new(new DbContextOptionsBuilder<HouseholdDbContext>().UseNpgsql(_connectionString).Options);

    /// <summary>Lets two requests read the profile, then saves them in the given order.</summary>
    private Task<(HttpResponseMessage First, HttpResponseMessage Second)> RaceOnTheProfileAsync(
        Guid personId, Func<Task<HttpResponseMessage>> first, Func<Task<HttpResponseMessage>> second)
        => RaceAsync(db => db.Database.ExecuteSqlAsync($"SELECT 1 FROM persons WHERE id = {personId} FOR UPDATE", Ct), first, second);

    /// <summary>Lets two requests queue for the lock of an account in the given order.</summary>
    private async Task<(HttpResponseMessage First, HttpResponseMessage Second)> RaceOnTheAccountAsync(
        Guid personId, Func<Task<HttpResponseMessage>> first, Func<Task<HttpResponseMessage>> second)
    {
        var subject = await SubjectAsync(personId);
        return await RaceAsync(
            db => db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({subject}, 0))", Ct), first, second);
    }

    private async Task<(HttpResponseMessage First, HttpResponseMessage Second)> RaceAsync(
        Func<HouseholdDbContext, Task> takeLock, Func<Task<HttpResponseMessage>> first, Func<Task<HttpResponseMessage>> second)
    {
        await using var db = Db();
        await using var hold = await db.Database.BeginTransactionAsync(Ct);
        await takeLock(db);
        var firstResponse = first();
        await WaitForBlockedRequestsAsync(db, 1);
        var secondResponse = second();
        await WaitForBlockedRequestsAsync(db, 2);
        await hold.RollbackAsync(Ct);
        return (await firstResponse, await secondResponse);
    }

    private async Task<string> SubjectAsync(Guid personId)
    {
        await using var db = Db();
        return (await db.Persons.SingleAsync(p => p.Id == PersonId.From(personId), Ct)).AuthSubject.ShouldNotBeNull();
    }

    private static async Task<Guid> InviteAsync(HttpClient owner, Guid householdId, string email)
    {
        var invite = await owner.PostAsJsonAsync($"/api/households/{householdId}/invitations", new { email, role = "Adult" }, Ct);
        invite.EnsureSuccessStatusCode();
        return (await invite.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;
    }

    /// <summary>Waits until so many requests queue for a lock, on a row or an account. The tests of this class have the database to themselves.</summary>
    private static async Task WaitForBlockedRequestsAsync(HouseholdDbContext db, int expected)
    {
        var waiting = 0;
        for (var attempt = 0; attempt < 100 && waiting < expected; attempt++)
        {
            // The caller has a transaction open, in which PostgreSQL would keep showing the connections of the first look.
            await db.Database.ExecuteSqlRawAsync("SELECT pg_stat_clear_snapshot(), pg_sleep(0.05)", Ct);
            waiting = await db.Database
                .SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")
                .SingleAsync(Ct);
        }

        waiting.ShouldBe(expected);
    }

    private static string NewEmail() => $"{Guid.NewGuid():N}@x.com";

    private HttpClient Client(string email, string name = "Early Bird")
        => _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: email, name: name);

    /// <summary>An owner with a managed member, and an account that signed in before the owner entered its address.</summary>
    private async Task<Scenario> SetUpAsync(bool inviteBeforeSignIn = false)
    {
        var owner = Client(NewEmail(), "Owner");
        await PersonIdAsync(owner);
        await CreateHouseholdAsync(owner, "Takeover House");
        var householdId = (await HouseholdAsync(owner)).Id;
        var add = await owner.PostAsJsonAsync($"/api/households/{householdId}/managed-members", new { displayName = "Kiddo", email = (string?)null, role = "Child", nickname = (string?)null }, Ct);
        add.EnsureSuccessStatusCode();
        var email = NewEmail();
        if (inviteBeforeSignIn)
            await InviteAsync(owner, householdId, email);
        var early = Client(email);
        return new Scenario(owner, householdId, Guid.Parse(add.Headers.Location!.ToString().Split('/')[^1]), early, await PersonIdAsync(early), email);
    }

    private static async Task CreateHouseholdAsync(HttpClient client, string name = "Own House")
        => (await client.PostAsJsonAsync("/api/households", new { name }, Ct)).EnsureSuccessStatusCode();

    private static async Task<Guid> PersonIdAsync(HttpClient client)
    {
        var sync = await client.PostAsync("/api/persons/me/sync", null, Ct);
        sync.EnsureSuccessStatusCode();
        return (await sync.Content.ReadFromJsonAsync<SyncBody>(Ct))!.PersonId;
    }

    private static Task<HttpResponseMessage> ConvertAsync(Scenario s, string? email = null)
        => s.Owner.PostAsJsonAsync($"/api/households/{s.HouseholdId}/members/{s.KidId}/convert-to-account", new { email = email ?? s.Email }, Ct);

    private static Task<HttpResponseMessage> AcceptAsync(HttpClient client, Guid personId)
        => client.PostAsync($"{Requests}/{personId}/accept", null, Ct);

    private static async Task<List<RequestBody>> RequestsAsync(HttpClient client)
        => (await client.GetFromJsonAsync<List<RequestBody>>(Requests, Ct))!;

    private static async Task<HouseholdBody> HouseholdAsync(HttpClient client)
        => (await client.GetFromJsonAsync<HouseholdBody>("/api/households/me", Ct))!;

    private static async Task<MemberBody> KidAsync(Scenario s)
        => (await HouseholdAsync(s.Owner)).Members.Single(m => m.PersonId == s.KidId);

    private static async Task<string?> CodeAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        response.StatusCode.ShouldBe(expected);
        return (await response.Content.ReadFromJsonAsync<ProblemBody>(Ct))!.Code;
    }

    private sealed record Scenario(HttpClient Owner, Guid HouseholdId, Guid KidId, HttpClient Early, Guid EarlyId, string Email);

    private sealed record RequestBody(Guid PersonId, string DisplayName, string HouseholdName, string Role);

    private sealed record InvitationBody(Guid InvitationId);

    private sealed record ListedInvitationBody(Guid Id);

    private sealed record ProblemBody(string? Code);

    private sealed record HouseholdBody(Guid Id, string Name, List<MemberBody> Members);

    private sealed record MemberBody(Guid PersonId, string DisplayName, string Role, bool IsManaged, string? PendingEmail, bool AwaitsAcceptance);

    private sealed record SyncBody(Guid PersonId);
}
