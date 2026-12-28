namespace Household.Api;

using System.Security.Claims;
using Household.Api.Identity;
using Household.Application.Commands.UpdatePreferences;
using Household.Application.Queries.GetPreferences;
using Household.Domain.ValueObjects;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

/// <summary>The account is the one in the token; neither endpoint takes an id from the request.</summary>
internal static class PreferencesEndpoints
{
    internal static IEndpointRouteBuilder MapPreferencesEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/persons/me/preferences")
            .RequireAuthorization()
            .WithTags("Persons");

        group.MapGet("", Get)
            .WithName("GetMyPreferences")
            .WithSummary("Get the preferences of the signed-in account");

        group.MapPatch("", Update)
            .WithName("UpdateMyPreferences")
            .WithSummary("Save the preferences that are sent and keep the others");

        return app;
    }

    private static async Task<Ok<PreferencesDto>> Get(ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<GetPreferencesQuery, PreferencesDto>(
            new GetPreferencesQuery(Subject(user)), ct));

    private static async Task<Ok<PreferencesDto>> Update(
        UpdatePreferencesRequest request, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        var changes = new PreferenceChanges(
            request.Language, request.Theme, request.Palette, request.EnergyUnit, request.WeightUnit,
            request.VolumeUnit, request.WeekStart, request.ThinSpaceThousands);

        return TypedResults.Ok(await dispatcher.SendAsync<UpdatePreferencesCommand, PreferencesDto>(
            new UpdatePreferencesCommand(Subject(user), changes, request.FillOnly), ct));
    }

    private static string Subject(ClaimsPrincipal user)
        => user.GetAuthSubject() ?? throw new UnauthorizedAccessException("Missing subject claim.");
}

internal sealed record UpdatePreferencesRequest(
    string? Language = null,
    string? Theme = null,
    string? Palette = null,
    string? EnergyUnit = null,
    string? WeightUnit = null,
    string? VolumeUnit = null,
    string? WeekStart = null,
    bool? ThinSpaceThousands = null,
    bool FillOnly = false);
