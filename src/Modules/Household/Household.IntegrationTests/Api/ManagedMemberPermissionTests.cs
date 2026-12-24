namespace Household.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using Household.IntegrationTests.Infrastructure;

/// <summary>
/// Who may add a managed member: an owner or an adult. Giving the member an email prepares linking
/// it to an account, which only an owner decides.
/// </summary>
public sealed class ManagedMemberPermissionTests : IClassFixture<HouseholdDatabaseFixture>, IDisposable
{
    private readonly HouseholdApiFactory _factory;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public ManagedMemberPermissionTests(HouseholdDatabaseFixture fixture)
        => _factory = new HouseholdApiFactory(fixture.ConnectionString);

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    /// <summary>An owner and an adult can add a managed member.</summary>
    /// <param name="role">The caller's role in the household.</param>
    [Theory]
    [InlineData("Owner")]
    [InlineData("Adult")]
    public async Task AddManagedMember_AsOwnerOrAdult_Returns201(string role)
    {
        var (caller, householdId) = await HouseholdWithCallerAsync(role);

        var response = await AddManagedMemberAsync(caller, householdId, email: null);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var members = await MembersAsync(caller, householdId);
        members.ShouldContain(m => m.DisplayName == "Kiddo" && m.IsManaged && m.Role == "Child");
    }

    /// <summary>A child and a guest are refused, and nobody is added.</summary>
    /// <param name="role">The caller's role in the household.</param>
    [Theory]
    [InlineData("Child")]
    [InlineData("Guest")]
    public async Task AddManagedMember_AsChildOrGuest_Returns403(string role)
    {
        var (caller, householdId) = await HouseholdWithCallerAsync(role);

        var response = await AddManagedMemberAsync(caller, householdId, email: null);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await MembersAsync(caller, householdId)).ShouldNotContain(m => m.DisplayName == "Kiddo");
    }

    /// <summary>An adult cannot set an email, and nobody is added.</summary>
    /// <param name="email">The address sent with the request, well formed or not.</param>
    [Theory]
    [InlineData("kiddo@x.com")]
    [InlineData("not-an-address")]
    public async Task AddManagedMember_AsAdultWithEmail_Returns403(string email)
    {
        var (caller, householdId) = await HouseholdWithCallerAsync("Adult");

        var response = await AddManagedMemberAsync(caller, householdId, email);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await MembersAsync(caller, householdId)).ShouldNotContain(m => m.DisplayName == "Kiddo");
    }

    /// <summary>An owner can still set an email.</summary>
    [Fact]
    public async Task AddManagedMember_AsOwnerWithEmail_Returns201()
    {
        var (owner, householdId) = await HouseholdWithCallerAsync("Owner");

        var response = await AddManagedMemberAsync(owner, householdId, $"{Guid.NewGuid():N}@x.com");

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    private static Task<HttpResponseMessage> AddManagedMemberAsync(HttpClient client, Guid householdId, string? email)
        => client.PostAsJsonAsync(
            $"/api/households/{householdId}/managed-members",
            new { displayName = "Kiddo", email, role = "Child", nickname = (string?)null },
            TestContext.Current.CancellationToken);

    private static async Task<List<MemberBody>> MembersAsync(HttpClient client, Guid householdId)
        => (await client.GetFromJsonAsync<List<MemberBody>>(
            $"/api/households/{householdId}/members", TestContext.Current.CancellationToken))!;

    private async Task<(HttpClient Client, string Email)> SignedInAsync(string name)
    {
        var email = $"{Guid.NewGuid():N}@x.com";
        var client = _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: email, name: name);
        (await client.PostAsync("/api/persons/me/sync", null, TestContext.Current.CancellationToken))
            .EnsureSuccessStatusCode();
        return (client, email);
    }

    private async Task<(HttpClient Caller, Guid HouseholdId)> HouseholdWithCallerAsync(string role)
    {
        var (owner, _) = await SignedInAsync("Owner");
        (await owner.PostAsJsonAsync("/api/households", new { name = "The House" }, TestContext.Current.CancellationToken))
            .EnsureSuccessStatusCode();
        var household = await owner.GetFromJsonAsync<HouseholdBody>(
            "/api/households/me", TestContext.Current.CancellationToken);

        if (role == "Owner")
            return (owner, household!.Id);

        var (member, email) = await SignedInAsync(role);
        var invite = await owner.PostAsJsonAsync(
            $"/api/households/{household!.Id}/invitations", new { email, role }, TestContext.Current.CancellationToken);
        invite.EnsureSuccessStatusCode();
        var invitation = await invite.Content.ReadFromJsonAsync<InvitationBody>(TestContext.Current.CancellationToken);
        (await member.PostAsync(
                $"/api/households/invitations/{invitation!.InvitationId}/accept", null, TestContext.Current.CancellationToken))
            .EnsureSuccessStatusCode();

        return (member, household.Id);
    }

    private sealed record HouseholdBody(Guid Id);

    private sealed record InvitationBody(Guid InvitationId);

    private sealed record MemberBody(string DisplayName, string Role, bool IsManaged);
}
