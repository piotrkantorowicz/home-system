namespace Household.IntegrationTests.Api;

using System.Net.Http.Json;
using System.Text.Json;
using global::Household.Infrastructure.Persistence;
using Household.IntegrationTests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shared.Infrastructure.Messaging.Ef.Outbox;

/// <summary>What the outbox holds for other modules after somebody is invited, accepts or declines, against a real PostgreSQL container.</summary>
public sealed class InvitationEventsTests : IClassFixture<HouseholdDatabaseFixture>, IDisposable
{
    private const string OakStreet = "Oak Street";

    private readonly HouseholdApiFactory _factory;
    private readonly string _ownerSubject = $"auth|{Guid.NewGuid():N}";
    private readonly string _inviteeSubject = $"auth|{Guid.NewGuid():N}";
    private readonly string _inviteeEmail = $"invitee-{Guid.NewGuid():N}@example.com";

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this class.</param>
    public InvitationEventsTests(HouseholdDatabaseFixture fixture)
        => _factory = new HouseholdApiFactory(fixture.ConnectionString);

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>An account that is invited is named as the recipient, with the language it has chosen.</summary>
    [Fact]
    public async Task Invite_AnExistingAccount_PublishesForTheInviteeInTheirLanguage()
    {
        var invitee = await SignInAsync(_inviteeSubject, _inviteeEmail, "Ben");
        await ChooseLanguageAsync(invitee, "pl");

        var (_, invitationId) = await InviteAsync();

        var message = (await MessagesAsync(invitationId)).ShouldHaveSingleItem();
        message.Type.ShouldBe("HouseholdInvitationReceivedIntegrationEvent");
        message.Body.ShouldBe(new Body(_inviteeSubject, "pl", invitationId, OakStreet, InvitedByName: "Ann", InviteeName: null));
    }

    /// <summary>Nobody can be told about an invitation to an address without an account.</summary>
    [Fact]
    public async Task Invite_AnUnknownAddress_PublishesNothing()
    {
        var (_, invitationId) = await InviteAsync();

        (await MessagesAsync(invitationId)).ShouldBeEmpty();
    }

    /// <summary>The person who sent the invitation hears who accepted, also when the account is newer than the invitation.</summary>
    [Fact]
    public async Task Accept_PublishesForTheInviter()
    {
        var (owner, invitationId) = await InviteAsync();
        await ChooseLanguageAsync(owner, "pl");
        var invitee = await SignInAsync(_inviteeSubject, _inviteeEmail, "Ben");

        (await invitee.PostAsync($"/api/households/invitations/{invitationId}/accept", null, Ct)).EnsureSuccessStatusCode();

        var message = (await MessagesAsync(invitationId)).ShouldHaveSingleItem();
        message.Type.ShouldBe("HouseholdInvitationAcceptedIntegrationEvent");
        message.Body.ShouldBe(new Body(_ownerSubject, "pl", invitationId, OakStreet, InvitedByName: null, InviteeName: "Ben"));
    }

    /// <summary>After a refusal the inviter reads the address they typed: the account's own name was never shown to them.</summary>
    [Fact]
    public async Task Decline_PublishesForTheInviterWithTheInvitedAddress()
    {
        var (_, invitationId) = await InviteAsync();
        var invitee = await SignInAsync(_inviteeSubject, _inviteeEmail, "Ben");

        (await invitee.PostAsync($"/api/households/invitations/{invitationId}/decline", null, Ct)).EnsureSuccessStatusCode();

        var message = (await MessagesAsync(invitationId)).ShouldHaveSingleItem();
        message.Type.ShouldBe("HouseholdInvitationDeclinedIntegrationEvent");
        message.Body.ShouldBe(new Body(_ownerSubject, "en", invitationId, OakStreet, InvitedByName: null, InviteeName: _inviteeEmail));
    }

    /// <summary>An owner who withdraws an invitation tells nobody.</summary>
    [Fact]
    public async Task Revoke_PublishesNothing()
    {
        var (owner, invitationId) = await InviteAsync();
        var householdId = (await owner.GetFromJsonAsync<Mine>("/api/households/me", Ct))!.Id;

        (await owner.DeleteAsync($"/api/households/{householdId}/invitations/{invitationId}", Ct)).EnsureSuccessStatusCode();

        (await MessagesAsync(invitationId)).ShouldBeEmpty();
    }

    private async Task<HttpClient> SignInAsync(string subject, string email, string name)
    {
        var client = _factory.CreateClientFor(subject, email, name);
        (await client.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        return client;
    }

    private static async Task ChooseLanguageAsync(HttpClient client, string language)
        => (await client.PatchAsJsonAsync("/api/persons/me/preferences", new { language }, Ct)).EnsureSuccessStatusCode();

    private async Task<(HttpClient Owner, Guid InvitationId)> InviteAsync()
    {
        var owner = await SignInAsync(_ownerSubject, $"{Guid.NewGuid():N}@example.com", "Ann");
        (await owner.PostAsJsonAsync("/api/households", new { name = OakStreet }, Ct)).EnsureSuccessStatusCode();
        var householdId = (await owner.GetFromJsonAsync<Mine>("/api/households/me", Ct))!.Id;

        var response = await owner.PostAsJsonAsync(
            $"/api/households/{householdId}/invitations", new { email = _inviteeEmail, role = "Adult" }, Ct);
        response.EnsureSuccessStatusCode();
        return (owner, (await response.Content.ReadFromJsonAsync<InviteResult>(Ct))!.InvitationId);
    }

    private async Task<IReadOnlyList<Message>> MessagesAsync(Guid invitationId)
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<HouseholdDbContext>();
        var rows = await db.Set<OutboxMessageEntity>().AsNoTracking()
            .Where(m => m.EventType.Contains("HouseholdInvitation"))
            .ToListAsync(Ct);

        return [.. rows
            .Select(m => new Message(
                m.EventType.Split(',')[0].Split('.')[^1],
                JsonSerializer.Deserialize<Body>(m.Payload, JsonSerializerOptions.Web)!))
            .Where(m => m.Body.InvitationId == invitationId)];
    }

    private sealed record Mine(Guid Id);
    private sealed record InviteResult(Guid InvitationId);
    private sealed record Message(string Type, Body Body);
    private sealed record Body(
        string UserId, string Locale, Guid InvitationId, string HouseholdName, string? InvitedByName, string? InviteeName);
}
