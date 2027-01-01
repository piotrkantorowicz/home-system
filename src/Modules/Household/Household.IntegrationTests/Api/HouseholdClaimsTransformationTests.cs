namespace Household.IntegrationTests.Api;

using System.Net.Http.Json;
using System.Security.Claims;
using Household.Api.Identity;
using Household.IntegrationTests.Infrastructure;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.DependencyInjection;

/// <summary>The household claims of a signed-in user come from the database, whatever the token holds.</summary>
public sealed class HouseholdClaimsTransformationTests : IClassFixture<HouseholdDatabaseFixture>, IDisposable
{
    private static readonly string[] Types = [HouseholdClaims.PersonId, HouseholdClaims.HouseholdId, HouseholdClaims.HouseholdRole];

    private readonly HouseholdApiFactory _factory;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public HouseholdClaimsTransformationTests(HouseholdDatabaseFixture fixture)
        => _factory = new HouseholdApiFactory(fixture.ConnectionString);

    /// <summary>Disposes the application factory created for this test instance.</summary>
    public void Dispose() => _factory.Dispose();

    /// <summary>A member gets their own values, once, also when the transformation runs again.</summary>
    [Fact]
    public async Task Transform_ForAMember_UsesTheValuesFromTheDatabase()
    {
        var sub = $"auth|{Guid.NewGuid():N}";
        var client = _factory.CreateClientFor(sub, name: "Owner");
        var ct = TestContext.Current.CancellationToken;
        var person = await (await client.PostAsync("/api/persons/me/sync", null, ct)).Content.ReadFromJsonAsync<SyncBody>(ct);
        (await client.PostAsJsonAsync("/api/households", new { name = "Claims House" }, ct)).EnsureSuccessStatusCode();

        var result = await TransformAsync(await TransformAsync(PrincipalWithOwnValues(sub)));

        result.FindAll(HouseholdClaims.PersonId).ShouldHaveSingleItem().Value.ShouldBe(person!.PersonId.ToString());
        result.FindAll(HouseholdClaims.HouseholdId).ShouldHaveSingleItem().Value.ShouldNotBe(Guid.Empty.ToString());
        result.FindAll(HouseholdClaims.HouseholdRole).ShouldHaveSingleItem().Value.ShouldBe("Owner");
    }

    /// <summary>Somebody without a household has none of the claims.</summary>
    [Fact]
    public async Task Transform_WithoutAHousehold_LeavesNoHouseholdClaims()
    {
        var result = await TransformAsync(PrincipalWithOwnValues($"auth|{Guid.NewGuid():N}"));

        result.Claims.ShouldNotContain(c => Types.Contains(c.Type));
    }

    private static ClaimsPrincipal PrincipalWithOwnValues(string sub)
        => new(new ClaimsIdentity(
            [
                new Claim("sub", sub),
                new Claim(HouseholdClaims.PersonId, Guid.NewGuid().ToString()),
                new Claim(HouseholdClaims.HouseholdId, Guid.Empty.ToString()),
                new Claim(HouseholdClaims.HouseholdRole, "Adult"),
            ],
            "Test"));

    private async Task<ClaimsPrincipal> TransformAsync(ClaimsPrincipal principal)
    {
        await using var scope = _factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<IClaimsTransformation>().TransformAsync(principal);
    }

    private sealed record SyncBody(Guid PersonId);
}
