namespace Household.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Household.Domain.ValueObjects;
using Household.Infrastructure.Persistence;
using Household.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// #220 — a managed member converted to an account keeps the same <c>PersonId</c> (and so
/// all personal data) when they first sign in.
/// </summary>
public sealed class ConvertManagedMemberToAccountTests : IClassFixture<HouseholdDatabaseFixture>, IDisposable
{
    private readonly HouseholdApiFactory _factory;
    private readonly string _connectionString;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public ConvertManagedMemberToAccountTests(HouseholdDatabaseFixture fixture)
    {
        _connectionString = fixture.ConnectionString;
        _factory = new HouseholdApiFactory(_connectionString);
    }

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    private async Task<HttpClient> OwnerWithHouseholdAsync()
    {
        var sub = $"auth|{Guid.NewGuid():N}";
        var client = _factory.CreateClientFor(sub, email: $"{Guid.NewGuid():N}@x.com", name: "Owner");
        (await client.PostAsync("/api/persons/me/sync", null)).EnsureSuccessStatusCode();
        (await client.PostAsJsonAsync("/api/households", new { name = "Convert House" })).EnsureSuccessStatusCode();
        return client;
    }

    /// <summary><c>ConvertedManagedMember</c> keeps its person id and when it first signs in.</summary>
    [Fact]
    public async Task ConvertedManagedMember_KeepsItsPersonId_WhenItFirstSignsIn()
    {
        var owner = await OwnerWithHouseholdAsync();
        var household = (await owner.GetFromJsonAsync<MyHouseholdBody>("/api/households/me", cancellationToken: TestContext.Current.CancellationToken))!;

        var kidEmail = $"{Guid.NewGuid():N}@x.com";
        var add = await owner.PostAsJsonAsync($"/api/households/{household.Id}/managed-members", new { displayName = "Kiddo", email = (string?)null, role = "Child", nickname = (string?)null }, cancellationToken: TestContext.Current.CancellationToken);
        add.StatusCode.ShouldBe(HttpStatusCode.Created);
        var managedPersonId = Guid.Parse(add.Headers.Location!.ToString().Split("/")[^1]);

        var convert = await owner.PostAsJsonAsync($"/api/households/{household.Id}/members/{managedPersonId}/convert-to-account", new { email = kidEmail }, cancellationToken: TestContext.Current.CancellationToken);
        convert.StatusCode.ShouldBe(HttpStatusCode.NoContent);

        // The kid signs in for the first time.
        var kid = _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: kidEmail, name: "Kiddo Grown");
        var sync = await kid.PostAsync("/api/persons/me/sync", null, TestContext.Current.CancellationToken);
        sync.EnsureSuccessStatusCode();
        var linkedPersonId = (await sync.Content.ReadFromJsonAsync<SyncBody>(cancellationToken: TestContext.Current.CancellationToken))!.PersonId;

        linkedPersonId.ShouldBe(managedPersonId);

        var me = await kid.GetFromJsonAsync<PersonMe>("/api/persons/me", cancellationToken: TestContext.Current.CancellationToken);
        me!.IsManaged.ShouldBeFalse();

        var members = await owner.GetFromJsonAsync<List<MemberBody>>($"/api/households/{household.Id}/members", cancellationToken: TestContext.Current.CancellationToken);
        var kiddo = members!.Single(m => m.PersonId == managedPersonId);
        kiddo.Role.ShouldBe("Child");
        kiddo.IsManaged.ShouldBeFalse();
        kiddo.PendingEmail.ShouldBeNull();
    }

    /// <summary>By a non owner: <c>ConvertToAccount</c> is forbidden.</summary>
    [Fact]
    public async Task ConvertToAccount_ByANonOwner_IsForbidden()
    {
        var owner = await OwnerWithHouseholdAsync();
        var household = (await owner.GetFromJsonAsync<MyHouseholdBody>("/api/households/me", cancellationToken: TestContext.Current.CancellationToken))!;

        var add = await owner.PostAsJsonAsync($"/api/households/{household.Id}/managed-members", new { displayName = "Kiddo", email = (string?)null, role = "Child", nickname = (string?)null }, cancellationToken: TestContext.Current.CancellationToken);
        var managedPersonId = Guid.Parse(add.Headers.Location!.ToString().Split("/")[^1]);

        var stranger = _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: $"{Guid.NewGuid():N}@x.com", name: "Nosy");
        (await stranger.PostAsync("/api/persons/me/sync", null, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();

        var convert = await stranger.PostAsJsonAsync($"/api/households/{household.Id}/members/{managedPersonId}/convert-to-account", new { email = $"{Guid.NewGuid():N}@x.com" }, cancellationToken: TestContext.Current.CancellationToken);

        convert.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
    }

    /// <summary>An address that belongs to an account or to another managed member is refused, in any letter case.</summary>
    /// <param name="ofAnotherManagedMember">Whether another managed member has the address, instead of an account.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ConvertToAccount_WhenAnotherPersonHasTheEmail_IsRefused(bool ofAnotherManagedMember)
    {
        var ct = TestContext.Current.CancellationToken;
        var owner = await OwnerWithHouseholdAsync();
        var household = await HouseholdOfAsync(owner);
        var kid = await AddKidAsync(owner, household.Id);
        var email = $"{Guid.NewGuid():N}@x.com";
        if (ofAnotherManagedMember)
            (await ConvertAsync(owner, household.Id, await AddKidAsync(owner, household.Id), email)).EnsureSuccessStatusCode();
        else
            (await _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: email, name: "Taken")
                .PostAsync("/api/persons/me/sync", null, ct)).EnsureSuccessStatusCode();

        var convert = await ConvertAsync(owner, household.Id, kid, email.ToUpperInvariant());

        convert.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await convert.Content.ReadFromJsonAsync<ProblemBody>(ct))!.Code.ShouldBe("household.email_in_use");
        (await HouseholdOfAsync(owner)).Members.Single(m => m.PersonId == kid).PendingEmail.ShouldBeNull();
    }

    /// <summary>Creating a managed member with an address follows the same rule as adding the address later.</summary>
    [Fact]
    public async Task CreateManagedMember_WhenAnotherPersonHasTheEmail_IsRefused()
    {
        var ct = TestContext.Current.CancellationToken;
        var owner = await OwnerWithHouseholdAsync();
        var household = await HouseholdOfAsync(owner);
        var email = $"{Guid.NewGuid():N}@x.com";
        await SignInAsync(email);

        var create = await CreateKidAsync(owner, household.Id, email);

        create.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await create.Content.ReadFromJsonAsync<ProblemBody>(ct))!.Code.ShouldBe("household.email_in_use");
        (await HouseholdOfAsync(owner)).Members.Count.ShouldBe(1);
    }

    /// <summary>An account can get the address after the owner entered it. It must not hide the managed member.</summary>
    [Fact]
    public async Task FirstSignIn_WhenAnAccountHasTheSameEmail_StillTakesOverTheProfile()
    {
        var ct = TestContext.Current.CancellationToken;
        var owner = await OwnerWithHouseholdAsync();
        var household = await HouseholdOfAsync(owner);
        var kid = await AddKidAsync(owner, household.Id);
        var email = $"{Guid.NewGuid():N}@x.com";
        await SignInAsync(email);
        // Written directly, because the API refuses this order. It makes a lookup by email alone meet the account first.
        await using (var db = new HouseholdDbContext(new DbContextOptionsBuilder<HouseholdDbContext>().UseNpgsql(_connectionString).Options))
        {
            var person = await db.Persons.SingleAsync(p => p.Id == PersonId.From(kid), ct);
            person.MarkPendingAccountLink(PersonEmail.Create(email), DateTime.UnixEpoch);
            await db.SaveChangesAsync(ct);
        }

        (await SignInAsync(email)).ShouldBe(kid);
    }

    /// <summary>Once the person has signed in, the refusal says why.</summary>
    [Fact]
    public async Task ConvertToAccount_AfterTheFirstSignIn_SaysThatTheyHaveAnAccount()
    {
        var ct = TestContext.Current.CancellationToken;
        var owner = await OwnerWithHouseholdAsync();
        var household = await HouseholdOfAsync(owner);
        var kid = await AddKidAsync(owner, household.Id);
        var email = $"{Guid.NewGuid():N}@x.com";
        (await ConvertAsync(owner, household.Id, kid, email)).EnsureSuccessStatusCode();
        (await SignInAsync(email)).ShouldBe(kid);

        var convert = await ConvertAsync(owner, household.Id, kid, $"{Guid.NewGuid():N}@x.com");

        convert.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await convert.Content.ReadFromJsonAsync<ProblemBody>(ct))!.Code.ShouldBe("household.already_has_account");
    }

    /// <summary>An address that does not fit the column is a bad request, on both routes that take one.</summary>
    [Fact]
    public async Task PendingEmail_WhenTooLong_IsABadRequest()
    {
        var owner = await OwnerWithHouseholdAsync();
        var household = await HouseholdOfAsync(owner);
        var kid = await AddKidAsync(owner, household.Id);
        var tooLong = $"{new string('a', 315)}@x.com";

        (await ConvertAsync(owner, household.Id, kid, tooLong)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await CreateKidAsync(owner, household.Id, tooLong)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await ConvertAsync(owner, household.Id, kid, tooLong[1..])).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    /// <summary>Until the first sign-in an owner may save the same address again, or correct it.</summary>
    [Fact]
    public async Task ConvertToAccount_BeforeTheFirstSignIn_CanBeRepeatedAndCorrected()
    {
        var owner = await OwnerWithHouseholdAsync();
        var household = await HouseholdOfAsync(owner);
        var kid = await AddKidAsync(owner, household.Id);
        var typo = $"{Guid.NewGuid():N}@x.com";
        var right = $"{Guid.NewGuid():N}@x.com";

        (await ConvertAsync(owner, household.Id, kid, typo)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ConvertAsync(owner, household.Id, kid, typo)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await ConvertAsync(owner, household.Id, kid, right)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await HouseholdOfAsync(owner)).Members.Single(m => m.PersonId == kid).PendingEmail.ShouldBe(right);
    }

    /// <summary>A profile that is gone for good must not keep its address, nor be taken over by a later sign-in.</summary>
    /// <param name="deleteHousehold">Whether the household is deleted, instead of the member removed.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PendingEmail_IsFreeAgain_WhenTheProfileIsGone(bool deleteHousehold)
    {
        var ct = TestContext.Current.CancellationToken;
        var owner = await OwnerWithHouseholdAsync();
        var household = await HouseholdOfAsync(owner);
        var gone = await AddKidAsync(owner, household.Id);
        var email = $"{Guid.NewGuid():N}@x.com";
        (await ConvertAsync(owner, household.Id, gone, email)).EnsureSuccessStatusCode();
        if (deleteHousehold)
        {
            (await owner.DeleteAsync($"/api/households/{household.Id}", ct)).EnsureSuccessStatusCode();
            (await owner.PostAsJsonAsync("/api/households", new { name = "Second House" }, ct)).EnsureSuccessStatusCode();
            household = await HouseholdOfAsync(owner);
        }
        else
        {
            (await owner.DeleteAsync($"/api/households/{household.Id}/members/{gone}", ct)).EnsureSuccessStatusCode();
        }

        var again = await AddKidAsync(owner, household.Id);
        (await ConvertAsync(owner, household.Id, again, email)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var kid = _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: email, name: "Kiddo");
        var sync = await kid.PostAsync("/api/persons/me/sync", null, ct);
        (await sync.Content.ReadFromJsonAsync<SyncBody>(ct))!.PersonId.ShouldBe(again);
    }

    /// <summary>The address is shown to owners only, on both routes that list members.</summary>
    /// <param name="role">The role of the member who looks.</param>
    [Theory]
    [InlineData("Adult")]
    [InlineData("Child")]
    [InlineData("Guest")]
    public async Task PendingEmail_IsShownToOwnersOnly(string role)
    {
        var ct = TestContext.Current.CancellationToken;
        var owner = await OwnerWithHouseholdAsync();
        var household = await HouseholdOfAsync(owner);
        var kid = await AddKidAsync(owner, household.Id);
        var email = $"{Guid.NewGuid():N}@x.com";
        (await ConvertAsync(owner, household.Id, kid, email)).EnsureSuccessStatusCode();
        var other = await JoinAsync(owner, household.Id, role);

        (await HouseholdOfAsync(owner)).Members.Single(m => m.PersonId == kid).PendingEmail.ShouldBe(email);
        (await MembersAsync(owner, household.Id, ct)).Single(m => m.PersonId == kid).PendingEmail.ShouldBe(email);
        (await HouseholdOfAsync(other)).Members.ShouldAllBe(m => m.PendingEmail == null);
        (await MembersAsync(other, household.Id, ct)).ShouldAllBe(m => m.PendingEmail == null);
    }

    /// <summary>The email of somebody with an account is never part of the member list.</summary>
    [Fact]
    public async Task PendingEmail_OfAMemberWithAnAccount_IsNotShown()
    {
        var owner = await OwnerWithHouseholdAsync();
        var household = await HouseholdOfAsync(owner);
        await JoinAsync(owner, household.Id, "Adult");

        var members = (await HouseholdOfAsync(owner)).Members;

        members.Count.ShouldBe(2);
        members.ShouldAllBe(m => m.PendingEmail == null);
    }

    private static async Task<MyHouseholdBody> HouseholdOfAsync(HttpClient client)
        => (await client.GetFromJsonAsync<MyHouseholdBody>("/api/households/me", TestContext.Current.CancellationToken))!;

    private static async Task<List<MemberBody>> MembersAsync(HttpClient client, Guid householdId, CancellationToken ct)
        => (await client.GetFromJsonAsync<List<MemberBody>>($"/api/households/{householdId}/members", ct))!;

    private static async Task<Guid> AddKidAsync(HttpClient owner, Guid householdId)
    {
        var add = await CreateKidAsync(owner, householdId, email: null);
        add.EnsureSuccessStatusCode();
        return Guid.Parse(add.Headers.Location!.ToString().Split("/")[^1]);
    }

    private static Task<HttpResponseMessage> CreateKidAsync(HttpClient owner, Guid householdId, string? email)
        => owner.PostAsJsonAsync($"/api/households/{householdId}/managed-members", new { displayName = "Kiddo", email, role = "Child", nickname = (string?)null }, TestContext.Current.CancellationToken);

    /// <summary>Signs in, as a new account unless a subject is given, and returns the id of the person.</summary>
    private async Task<Guid> SignInAsync(string email, string? subject = null)
    {
        var ct = TestContext.Current.CancellationToken;
        var client = _factory.CreateClientFor(subject ?? $"auth|{Guid.NewGuid():N}", email: email, name: "Somebody");
        var sync = await client.PostAsync("/api/persons/me/sync", null, ct);
        sync.EnsureSuccessStatusCode();
        return (await sync.Content.ReadFromJsonAsync<SyncBody>(ct))!.PersonId;
    }

    private static Task<HttpResponseMessage> ConvertAsync(HttpClient owner, Guid householdId, Guid personId, string email)
        => owner.PostAsJsonAsync($"/api/households/{householdId}/members/{personId}/convert-to-account", new { email }, TestContext.Current.CancellationToken);

    private async Task<HttpClient> JoinAsync(HttpClient owner, Guid householdId, string role)
    {
        var ct = TestContext.Current.CancellationToken;
        var email = $"{Guid.NewGuid():N}@x.com";
        var client = _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: email, name: role);
        (await client.PostAsync("/api/persons/me/sync", null, ct)).EnsureSuccessStatusCode();
        var invite = await owner.PostAsJsonAsync($"/api/households/{householdId}/invitations", new { email, role }, ct);
        invite.EnsureSuccessStatusCode();
        var invitationId = (await invite.Content.ReadFromJsonAsync<InvitationBody>(ct))!.InvitationId;
        (await client.PostAsync($"/api/households/invitations/{invitationId}/accept", null, ct)).EnsureSuccessStatusCode();
        return client;
    }

    private sealed record InvitationBody(Guid InvitationId);

    private sealed record ProblemBody(string? Code);

    private sealed record MyHouseholdBody(Guid Id, string Name, string MyRole, List<MemberBody> Members);

    private sealed record MemberBody(Guid PersonId, string DisplayName, string Role, bool IsManaged, string? PendingEmail);

    private sealed record SyncBody(Guid PersonId);

    private sealed record PersonMe(Guid Id, string DisplayName, string? Email, string? AvatarUrl, bool IsManaged);
}
