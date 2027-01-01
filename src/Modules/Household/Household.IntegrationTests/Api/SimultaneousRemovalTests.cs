namespace Household.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;
using Household.Infrastructure.Persistence;
using Household.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;

/// <summary>#1254 — a member or a household is removed while another request changes the same.</summary>
public sealed class SimultaneousRemovalTests : IClassFixture<HouseholdDatabaseFixture>, IDisposable
{
    private readonly HouseholdApiFactory _factory;
    private readonly string _connectionString;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public SimultaneousRemovalTests(HouseholdDatabaseFixture fixture)
    {
        _connectionString = fixture.ConnectionString;
        _factory = new HouseholdApiFactory(_connectionString);
    }

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>The second of two removals is refused with a reason, whether or not the member has an account.</summary>
    /// <param name="managed">Whether the member is managed, instead of having an account.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RemoveMember_TwiceAtOnce_RefusesTheSecond(bool managed)
    {
        var s = await SetUpAsync();
        var memberId = managed ? s.KidId : await JoinAsync(s);

        var (first, second) = await RequestRace.RunAsync(
            _connectionString,
            db => db.Database.ExecuteSqlAsync($"SELECT 1 FROM household_members WHERE person_id = {memberId} FOR UPDATE", Ct),
            () => RemoveAsync(s, memberId),
            () => RemoveAsync(s, memberId),
            Ct);

        first.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await ShouldBeChangedMeanwhileAsync(second);
    }

    /// <summary>The second of two deletions is refused with a reason.</summary>
    [Fact]
    public async Task DeleteHousehold_TwiceAtOnce_RefusesTheSecond()
    {
        var s = await SetUpAsync();

        var (first, second) = await RequestRace.RunAsync(
            _connectionString, db => LockPersonAsync(db, s.KidId), () => DeleteAsync(s), () => DeleteAsync(s), Ct);

        first.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await ShouldBeChangedMeanwhileAsync(second);
    }

    /// <summary>Removing a member, or their household, and preparing their account: only the first one is saved.</summary>
    /// <param name="deleteHousehold">Whether the whole household is deleted.</param>
    /// <param name="removalFirst">Whether the removal is saved first.</param>
    [Theory]
    [InlineData(false, true)]
    [InlineData(false, false)]
    [InlineData(true, true)]
    [InlineData(true, false)]
    public async Task Removal_WhileTheMembersAccountIsPrepared_LetsOnlyTheFirstThrough(bool deleteHousehold, bool removalFirst)
    {
        var s = await SetUpAsync();
        var email = NewEmail();
        Task<HttpResponseMessage> Remove() => deleteHousehold ? DeleteAsync(s) : RemoveAsync(s, s.KidId);
        Task<HttpResponseMessage> Prepare() => PrepareAccountAsync(s, email);

        var (first, second) = await RequestRace.RunAsync(
            _connectionString, db => LockPersonAsync(db, s.KidId), removalFirst ? Remove : Prepare, removalFirst ? Prepare : Remove, Ct);

        first.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await ShouldBeChangedMeanwhileAsync(second);
        var account = Client(email);
        await PersonIdAsync(account);
        var accept = await account.PostAsync($"/api/persons/me/takeover-requests/{s.KidId}/accept", null, Ct);
        accept.StatusCode.ShouldBe(removalFirst ? HttpStatusCode.NotFound : HttpStatusCode.NoContent);
    }

    /// <summary>
    /// Preparing the account waits for the account that has the address already. A removal saved meanwhile is noticed,
    /// although the household was read before it.
    /// </summary>
    /// <param name="deleteHousehold">Whether the whole household is deleted.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PrepareAccount_WhenTheMemberIsRemovedWhileItWaits_IsRefused(bool deleteHousehold)
    {
        var s = await SetUpAsync();
        var email = NewEmail();
        var subject = $"auth|{Guid.NewGuid():N}";
        await PersonIdAsync(_factory.CreateClientFor(subject, email: email, name: "Early Bird"));
        await using var db = Db();
        await using var hold = await db.Database.BeginTransactionAsync(Ct);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({subject}, 0))", Ct);

        var prepare = PrepareAccountAsync(s, email);
        await RequestRace.WaitForBlockedRequestsAsync(db, 1, Ct);
        var removal = await (deleteHousehold ? DeleteAsync(s) : RemoveAsync(s, s.KidId));
        await hold.RollbackAsync(Ct);
        var prepared = await prepare;

        removal.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await ShouldBeRefusedAsync(prepared, "household.member_not_found");
        await using var after = Db();
        (await after.Persons.SingleAsync(p => p.Id == PersonId.From(s.KidId), Ct)).Email.ShouldBeNull();
    }

    /// <summary>A first sign-in is matched only to somebody who is still in a household.</summary>
    [Fact]
    public async Task FirstSignIn_IsNotMatchedToAPersonWithoutAHousehold()
    {
        var email = NewEmail();
        var goneId = await AddPersonWithoutHouseholdAsync(email);

        (await PersonIdAsync(Client(email))).ShouldNotBe(goneId);
    }

    /// <summary>An invitation is for whoever signs in with the address, not for somebody without a household who still has it.</summary>
    [Fact]
    public async Task Invitation_ToTheAddressOfAPersonWithoutAHousehold_CanBeAccepted()
    {
        var s = await SetUpAsync();
        var email = NewEmail();
        await AddPersonWithoutHouseholdAsync(email);
        var invite = await s.Owner.PostAsJsonAsync($"/api/households/{s.HouseholdId}/invitations", new { email, role = "Adult" }, Ct);
        var invitationId = (await invite.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;
        var invitee = Client(email);
        await PersonIdAsync(invitee);

        var accept = await invitee.PostAsync($"/api/households/invitations/{invitationId}/accept", null, Ct);

        accept.IsSuccessStatusCode.ShouldBeTrue();
        (await invitee.GetFromJsonAsync<HouseholdBody>("/api/households/me", Ct))!.Id.ShouldBe(s.HouseholdId);
    }

    /// <summary>The address of somebody without a household is free for a member.</summary>
    [Fact]
    public async Task PrepareAccount_WithTheAddressOfAPersonWithoutAHousehold_IsAllowed()
    {
        var s = await SetUpAsync();
        var email = NewEmail();
        await AddPersonWithoutHouseholdAsync(email);

        var prepare = await PrepareAccountAsync(s, email);

        prepare.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var account = Client(email);
        await PersonIdAsync(account);
        (await account.PostAsync($"/api/persons/me/takeover-requests/{s.KidId}/accept", null, Ct)).EnsureSuccessStatusCode();
        (await PersonIdAsync(account)).ShouldBe(s.KidId);
    }

    private async Task<Guid> AddPersonWithoutHouseholdAsync(string email)
    {
        var person = Person.CreateManaged(PersonId.New(), "Gone", PersonEmail.Create(email), DateTime.UtcNow);
        await using var db = Db();
        db.Persons.Add(person);
        await db.SaveChangesAsync(Ct);
        return person.Id.Value;
    }

    private HouseholdDbContext Db()
        => new(new DbContextOptionsBuilder<HouseholdDbContext>().UseNpgsql(_connectionString).Options);

    private static Task<int> LockPersonAsync(HouseholdDbContext db, Guid personId)
        => db.Database.ExecuteSqlAsync($"SELECT 1 FROM persons WHERE id = {personId} FOR UPDATE", Ct);

    private static string NewEmail() => $"{Guid.NewGuid():N}@x.com";

    private HttpClient Client(string email) => _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: email, name: "Somebody");

    private async Task<Scenario> SetUpAsync()
    {
        var owner = Client(NewEmail());
        await PersonIdAsync(owner);
        (await owner.PostAsJsonAsync("/api/households", new { name = "Race House" }, Ct)).EnsureSuccessStatusCode();
        var householdId = (await owner.GetFromJsonAsync<HouseholdBody>("/api/households/me", Ct))!.Id;
        var add = await owner.PostAsJsonAsync($"/api/households/{householdId}/managed-members", new { displayName = "Kiddo", email = (string?)null, role = "Child", nickname = (string?)null }, Ct);
        add.EnsureSuccessStatusCode();
        return new Scenario(owner, householdId, Guid.Parse(add.Headers.Location!.ToString().Split('/')[^1]));
    }

    private async Task<Guid> JoinAsync(Scenario s)
    {
        var email = NewEmail();
        var client = Client(email);
        var personId = await PersonIdAsync(client);
        var invite = await s.Owner.PostAsJsonAsync($"/api/households/{s.HouseholdId}/invitations", new { email, role = "Adult" }, Ct);
        var invitationId = (await invite.Content.ReadFromJsonAsync<InvitationBody>(Ct))!.InvitationId;
        (await client.PostAsync($"/api/households/invitations/{invitationId}/accept", null, Ct)).EnsureSuccessStatusCode();
        return personId;
    }

    private static Task<HttpResponseMessage> RemoveAsync(Scenario s, Guid personId)
        => s.Owner.DeleteAsync($"/api/households/{s.HouseholdId}/members/{personId}", Ct);

    private static Task<HttpResponseMessage> DeleteAsync(Scenario s) => s.Owner.DeleteAsync($"/api/households/{s.HouseholdId}", Ct);

    private static Task<HttpResponseMessage> PrepareAccountAsync(Scenario s, string email)
        => s.Owner.PostAsJsonAsync($"/api/households/{s.HouseholdId}/members/{s.KidId}/convert-to-account", new { email }, Ct);

    private static async Task<Guid> PersonIdAsync(HttpClient client)
    {
        var sync = await client.PostAsync("/api/persons/me/sync", null, Ct);
        sync.EnsureSuccessStatusCode();
        return (await sync.Content.ReadFromJsonAsync<SyncBody>(Ct))!.PersonId;
    }

    private static Task ShouldBeChangedMeanwhileAsync(HttpResponseMessage response)
        => ShouldBeRefusedAsync(response, "household.changed_meanwhile");

    private static async Task ShouldBeRefusedAsync(HttpResponseMessage response, string code)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await response.Content.ReadFromJsonAsync<ProblemBody>(Ct))!.Code.ShouldBe(code);
    }

    private sealed record Scenario(HttpClient Owner, Guid HouseholdId, Guid KidId);

    private sealed record HouseholdBody(Guid Id);

    private sealed record InvitationBody(Guid InvitationId);

    private sealed record ProblemBody(string? Code);

    private sealed record SyncBody(Guid PersonId);
}
