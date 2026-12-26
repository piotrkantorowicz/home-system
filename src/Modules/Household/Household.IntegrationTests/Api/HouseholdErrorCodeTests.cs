namespace Household.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Household.IntegrationTests.Infrastructure;

/// <summary>
/// The <c>code</c> of each refusal the UI translates, through the HTTP surface against a real database.
/// </summary>
public sealed class HouseholdErrorCodeTests : IClassFixture<HouseholdDatabaseFixture>, IDisposable
{
    private readonly HouseholdApiFactory _factory;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public HouseholdErrorCodeTests(HouseholdDatabaseFixture fixture)
        => _factory = new HouseholdApiFactory(fixture.ConnectionString);

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    /// <summary>A person who is not (or no longer) a member is told so.</summary>
    [Fact]
    public async Task Rename_ByNonMember_ReturnsNotMember()
    {
        var owner = await HouseholdOwnerAsync();
        var stranger = await SignedInAsync();

        var response = await stranger.Client.PutAsJsonAsync($"/api/households/{owner.HouseholdId}", new { name = "X" }, TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(response, HttpStatusCode.Forbidden, "household.not_member");
    }

    /// <summary>A household that is gone.</summary>
    [Fact]
    public async Task Rename_UnknownHousehold_ReturnsNotFound()
    {
        var stranger = await SignedInAsync();

        var response = await stranger.Client.PutAsJsonAsync($"/api/households/{Guid.CreateVersion7()}", new { name = "X" }, TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(response, HttpStatusCode.NotFound, "household.not_found");
    }

    /// <summary>Owner-only and owner-or-adult operations name the role they need.</summary>
    [Fact]
    public async Task Operations_ByChild_ReturnTheRequiredRole()
    {
        var owner = await HouseholdOwnerAsync();
        var child = await JoinedAsync(owner, "Child");

        var rename = await child.Client.PutAsJsonAsync($"/api/households/{owner.HouseholdId}", new { name = "X" }, TestContext.Current.CancellationToken);
        var add = await child.Client.PostAsJsonAsync($"/api/households/{owner.HouseholdId}/managed-members", new { displayName = "Kid", role = "Child" }, TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(rename, HttpStatusCode.Forbidden, "household.owner_required");
        await ShouldFailWithAsync(add, HttpStatusCode.Forbidden, "household.owner_or_adult_required");
    }

    /// <summary>The last owner stays.</summary>
    [Fact]
    public async Task Leave_ByOnlyOwner_ReturnsLastOwner()
    {
        var owner = await HouseholdOwnerAsync();

        var response = await owner.Client.PostAsync($"/api/households/{owner.HouseholdId}/leave", null, TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(response, HttpStatusCode.UnprocessableEntity, "household.last_owner");
    }

    /// <summary>The owner role is refused for a managed member.</summary>
    [Fact]
    public async Task OwnerRole_ForManagedMember_ReturnsOwnerRoleNotAllowed()
    {
        var owner = await HouseholdOwnerAsync();
        (await owner.Client.PostAsJsonAsync($"/api/households/{owner.HouseholdId}/managed-members", new { displayName = "Kid", role = "Child" }, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        var mine = await owner.Client.GetFromJsonAsync<Mine>("/api/households/me", TestContext.Current.CancellationToken);
        var kid = mine!.Members.Single(m => m.IsManaged).PersonId;

        var change = await owner.Client.PutAsJsonAsync($"/api/households/{owner.HouseholdId}/members/{kid}/role", new { role = "Owner" }, TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(change, HttpStatusCode.UnprocessableEntity, "household.owner_role_not_allowed");
    }

    /// <summary>Changing somebody who was removed meanwhile.</summary>
    [Fact]
    public async Task ChangeRole_OfNonMember_ReturnsMemberNotFound()
    {
        var owner = await HouseholdOwnerAsync();

        var response = await owner.Client.PutAsJsonAsync($"/api/households/{owner.HouseholdId}/members/{Guid.CreateVersion7()}/role", new { role = "Adult" }, TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(response, HttpStatusCode.UnprocessableEntity, "household.member_not_found");
    }

    /// <summary>Each way an invitee cannot be invited has its own reason.</summary>
    [Fact]
    public async Task Invite_RefusedInvitee_ReturnsItsReason()
    {
        var owner = await HouseholdOwnerAsync();
        var member = await JoinedAsync(owner, "Adult");
        var elsewhere = await HouseholdOwnerAsync();
        var registered = await SignedInAsync();
        var unknown = $"{Guid.CreateVersion7():N}@example.com";
        (await InviteAsync(owner, unknown)).EnsureSuccessStatusCode();
        (await InviteAsync(owner, registered.Email)).EnsureSuccessStatusCode();

        await ShouldFailWithAsync(await InviteAsync(owner, member.Email), HttpStatusCode.UnprocessableEntity, "household.already_member");
        await ShouldFailWithAsync(await InviteAsync(owner, elsewhere.Email), HttpStatusCode.UnprocessableEntity, "household.person_in_other_household");
        await ShouldFailWithAsync(await InviteAsync(owner, unknown), HttpStatusCode.UnprocessableEntity, "household.duplicate_invitation");
        await ShouldFailWithAsync(await InviteAsync(owner, registered.Email), HttpStatusCode.UnprocessableEntity, "household.duplicate_invitation");
    }

    /// <summary>A second household is refused when creating one and when accepting an invitation.</summary>
    [Fact]
    public async Task CreateOrAccept_WhenAlreadyInHousehold_ReturnsAlreadyInHousehold()
    {
        var owner = await HouseholdOwnerAsync();
        var invitee = await SignedInAsync();
        var invitationId = await InvitationIdAsync(await InviteAsync(owner, invitee.Email));
        (await invitee.Client.PostAsJsonAsync("/api/households", new { name = "Own" }, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();

        var accept = await invitee.Client.PostAsync($"/api/households/invitations/{invitationId}/accept", null, TestContext.Current.CancellationToken);
        var create = await invitee.Client.PostAsJsonAsync("/api/households", new { name = "Second" }, TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(accept, HttpStatusCode.UnprocessableEntity, "household.already_in_household");
        await ShouldFailWithAsync(create, HttpStatusCode.UnprocessableEntity, "household.already_in_household");
    }

    /// <summary>A revoked invitation is resolved; an old one has expired.</summary>
    [Fact]
    public async Task Accept_RevokedOrExpired_ReturnsItsReason()
    {
        var owner = await HouseholdOwnerAsync();
        var revoked = await SignedInAsync();
        var revokedId = await InvitationIdAsync(await InviteAsync(owner, revoked.Email));
        (await owner.Client.DeleteAsync($"/api/households/{owner.HouseholdId}/invitations/{revokedId}", TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        var late = await SignedInAsync();
        var lateId = await InvitationIdAsync(await InviteAsync(owner, late.Email));

        var resolved = await revoked.Client.PostAsync($"/api/households/invitations/{revokedId}/accept", null, TestContext.Current.CancellationToken);
        _factory.Clock.Advance(TimeSpan.FromDays(31));
        var expired = await late.Client.PostAsync($"/api/households/invitations/{lateId}/accept", null, TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(resolved, HttpStatusCode.UnprocessableEntity, "household.invitation_resolved");
        await ShouldFailWithAsync(expired, HttpStatusCode.UnprocessableEntity, "household.invitation_expired");
    }

    /// <summary>An invitation that does not exist, or that somebody else was sent.</summary>
    [Fact]
    public async Task AnswerOrRevoke_InvitationNotTheirs_ReturnsInvitationNotFound()
    {
        var owner = await HouseholdOwnerAsync();
        var invitee = await SignedInAsync();
        var stranger = await SignedInAsync();
        var invitationId = await InvitationIdAsync(await InviteAsync(owner, invitee.Email));
        var unknown = Guid.CreateVersion7();

        var accept = await stranger.Client.PostAsync($"/api/households/invitations/{unknown}/accept", null, TestContext.Current.CancellationToken);
        var decline = await stranger.Client.PostAsync($"/api/households/invitations/{unknown}/decline", null, TestContext.Current.CancellationToken);
        var revoke = await owner.Client.DeleteAsync($"/api/households/{owner.HouseholdId}/invitations/{unknown}", TestContext.Current.CancellationToken);
        var acceptOthers = await stranger.Client.PostAsync($"/api/households/invitations/{invitationId}/accept", null, TestContext.Current.CancellationToken);
        var declineOthers = await stranger.Client.PostAsync($"/api/households/invitations/{invitationId}/decline", null, TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(accept, HttpStatusCode.NotFound, "household.invitation_not_found");
        await ShouldFailWithAsync(decline, HttpStatusCode.NotFound, "household.invitation_not_found");
        await ShouldFailWithAsync(revoke, HttpStatusCode.NotFound, "household.invitation_not_found");
        await ShouldFailWithAsync(acceptOthers, HttpStatusCode.Forbidden, "household.invitation_not_found");
        await ShouldFailWithAsync(declineOthers, HttpStatusCode.Forbidden, "household.invitation_not_found");
    }

    /// <summary>A person who is not a member cannot read the pending invitations.</summary>
    [Fact]
    public async Task ListInvitations_ByNonMember_ReturnsNotMember()
    {
        var owner = await HouseholdOwnerAsync();
        var stranger = await SignedInAsync();

        var response = await stranger.Client.GetAsync($"/api/households/{owner.HouseholdId}/invitations", TestContext.Current.CancellationToken);

        await ShouldFailWithAsync(response, HttpStatusCode.Forbidden, "household.not_member");
    }

    private async Task<Account> SignedInAsync()
    {
        var email = $"{Guid.CreateVersion7():N}@example.com";
        var client = _factory.CreateClientFor($"auth|{Guid.NewGuid():N}", email: email, name: "Person");
        (await client.PostAsync("/api/persons/me/sync", null, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        return new Account(client, email, Guid.Empty);
    }

    private async Task<Account> HouseholdOwnerAsync()
    {
        var account = await SignedInAsync();
        (await account.Client.PostAsJsonAsync("/api/households", new { name = "Home" }, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        var mine = await account.Client.GetFromJsonAsync<Mine>("/api/households/me", TestContext.Current.CancellationToken);
        return account with { HouseholdId = mine!.Id };
    }

    private async Task<Account> JoinedAsync(Account owner, string role)
    {
        var account = await SignedInAsync();
        var invitationId = await InvitationIdAsync(await InviteAsync(owner, account.Email, role));
        (await account.Client.PostAsync($"/api/households/invitations/{invitationId}/accept", null, TestContext.Current.CancellationToken)).EnsureSuccessStatusCode();
        return account with { HouseholdId = owner.HouseholdId };
    }

    private static Task<HttpResponseMessage> InviteAsync(Account owner, string email, string role = "Adult")
        => owner.Client.PostAsJsonAsync($"/api/households/{owner.HouseholdId}/invitations", new { email, role }, TestContext.Current.CancellationToken);

    private static async Task<Guid> InvitationIdAsync(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<Invited>(TestContext.Current.CancellationToken))!.InvitationId;
    }

    private static async Task ShouldFailWithAsync(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        response.StatusCode.ShouldBe(status);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        body.RootElement.GetProperty("code").GetString().ShouldBe(code);
    }

    private sealed record Account(HttpClient Client, string Email, Guid HouseholdId);

    private sealed record Invited(Guid InvitationId);

    private sealed record Mine(Guid Id, List<Member> Members);

    private sealed record Member(Guid PersonId, bool IsManaged);
}
