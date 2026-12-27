namespace Household.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Household.IntegrationTests.Infrastructure;

/// <summary>Renaming a managed member over HTTP: an owner or adult, and only a member without a login.</summary>
public sealed class RenameManagedMemberTests : IClassFixture<HouseholdDatabaseFixture>, IDisposable
{
    private readonly HouseholdApiFactory _factory;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public RenameManagedMemberTests(HouseholdDatabaseFixture fixture)
        => _factory = new HouseholdApiFactory(fixture.ConnectionString);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    /// <summary>The owner's new name is listed, on the same person.</summary>
    [Fact]
    public async Task Rename_AsOwner_Returns204AndListsTheNewName()
    {
        var (owner, householdId) = await NewHouseholdAsync();
        var kidId = await AddKidAsync(owner, householdId);

        var response = await RenameAsync(owner, householdId, kidId, "  Adam ");

        response.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await MembersAsync(owner, householdId)).ShouldContain(m => m.PersonId == kidId && m.DisplayName == "Adam" && m.IsManaged);
    }

    /// <summary>A blank name is a validation error and nothing changes.</summary>
    [Fact]
    public async Task Rename_WithBlankName_Returns400()
    {
        var (owner, householdId) = await NewHouseholdAsync();
        var kidId = await AddKidAsync(owner, householdId);

        var response = await RenameAsync(owner, householdId, kidId, "   ");

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await MembersAsync(owner, householdId)).ShouldContain(m => m.PersonId == kidId && m.DisplayName == "Kiddo");
    }

    /// <summary>An adult may rename, like they may add.</summary>
    [Fact]
    public async Task Rename_AsAdult_Returns204()
    {
        var (owner, householdId) = await NewHouseholdAsync();
        var kidId = await AddKidAsync(owner, householdId);
        var adult = await JoinAsync(owner, householdId, "Adult");

        var response = await RenameAsync(adult, householdId, kidId, "Adam");

        response.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await MembersAsync(owner, householdId)).ShouldContain(m => m.PersonId == kidId && m.DisplayName == "Adam");
    }

    /// <summary>A child and a guest are refused and nothing changes.</summary>
    /// <param name="role">The caller's role in the household.</param>
    [Theory]
    [InlineData("Child")]
    [InlineData("Guest")]
    public async Task Rename_AsChildOrGuest_Returns403(string role)
    {
        var (owner, householdId) = await NewHouseholdAsync();
        var kidId = await AddKidAsync(owner, householdId);
        var caller = await JoinAsync(owner, householdId, role);

        var response = await RenameAsync(caller, householdId, kidId, "Adam");

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await MembersAsync(owner, householdId)).ShouldContain(m => m.PersonId == kidId && m.DisplayName == "Kiddo");
    }

    /// <summary>Somebody outside the household is refused.</summary>
    [Fact]
    public async Task Rename_ByANonMember_Returns403()
    {
        var (owner, householdId) = await NewHouseholdAsync();
        var kidId = await AddKidAsync(owner, householdId);
        var (outsider, _) = await NewHouseholdAsync();

        var response = await RenameAsync(outsider, householdId, kidId, "Adam");

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await MembersAsync(owner, householdId)).ShouldContain(m => m.PersonId == kidId && m.DisplayName == "Kiddo");
    }

    /// <summary>A member with a login takes their name from their account.</summary>
    [Fact]
    public async Task Rename_OfAccountMember_Returns422()
    {
        var (owner, householdId) = await NewHouseholdAsync();
        await JoinAsync(owner, householdId, "Adult");
        var adultId = (await MembersAsync(owner, householdId)).Single(m => m.Role == "Adult").PersonId;

        var response = await RenameAsync(owner, householdId, adultId, "Adam");

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await MembersAsync(owner, householdId)).ShouldContain(m => m.PersonId == adultId && m.DisplayName == "Adult");
    }

    /// <summary>Another household's managed member is out of reach.</summary>
    [Fact]
    public async Task Rename_OfAnotherHouseholdsMember_Returns422()
    {
        var (owner, householdId) = await NewHouseholdAsync();
        var (other, otherId) = await NewHouseholdAsync();
        var kidId = await AddKidAsync(other, otherId);

        var response = await RenameAsync(owner, householdId, kidId, "Adam");

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await MembersAsync(other, otherId)).ShouldContain(m => m.PersonId == kidId && m.DisplayName == "Kiddo");
    }

    private static Task<HttpResponseMessage> RenameAsync(HttpClient client, Guid householdId, Guid personId, string name)
        => client.PutAsJsonAsync($"/api/households/{householdId}/members/{personId}/name", new { displayName = name }, Ct);

    private static async Task<List<MemberBody>> MembersAsync(HttpClient client, Guid householdId)
        => (await client.GetFromJsonAsync<List<MemberBody>>($"/api/households/{householdId}/members", Ct))!;

    private static async Task<Guid> AddKidAsync(HttpClient owner, Guid householdId)
    {
        var response = await owner.PostAsJsonAsync(
            $"/api/households/{householdId}/managed-members",
            new { displayName = "Kiddo", email = (string?)null, role = "Child", nickname = (string?)null },
            Ct);
        response.EnsureSuccessStatusCode();
        return Guid.Parse(response.Headers.Location!.ToString().Split('/')[^1]);
    }

    private async Task<(HttpClient Client, string Email)> SignedInAsync(string name)
    {
        var email = $"{Guid.NewGuid():N}@x.com";
        var client = _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: email, name: name);
        (await client.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        return (client, email);
    }

    private async Task<(HttpClient Owner, Guid HouseholdId)> NewHouseholdAsync()
    {
        var (owner, _) = await SignedInAsync("Owner");
        (await owner.PostAsJsonAsync("/api/households", new { name = "The House" }, Ct)).EnsureSuccessStatusCode();
        var household = await owner.GetFromJsonAsync<HouseholdBody>("/api/households/me", Ct);
        return (owner, household!.Id);
    }

    private async Task<HttpClient> JoinAsync(HttpClient owner, Guid householdId, string role)
    {
        var (member, email) = await SignedInAsync(role);
        var invite = await owner.PostAsJsonAsync($"/api/households/{householdId}/invitations", new { email, role }, Ct);
        invite.EnsureSuccessStatusCode();
        var invitation = await invite.Content.ReadFromJsonAsync<InvitationBody>(Ct);
        (await member.PostAsync($"/api/households/invitations/{invitation!.InvitationId}/accept", null, Ct))
            .EnsureSuccessStatusCode();
        return member;
    }

    private sealed record HouseholdBody(Guid Id);

    private sealed record InvitationBody(Guid InvitationId);

    private sealed record MemberBody(Guid PersonId, string DisplayName, string Role, bool IsManaged);
}
