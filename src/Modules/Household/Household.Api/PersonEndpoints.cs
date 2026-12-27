namespace Household.Api;

using System.Security.Claims;
using Household.Api.Identity;
using Household.Application.Commands.AcceptProfileTakeover;
using Household.Application.Commands.DeclineProfileTakeover;
using Household.Application.Commands.SyncCurrentPerson;
using Household.Application.Queries.GetCurrentPerson;
using Household.Application.Queries.ListMyTakeoverRequests;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Routing;
using Shared.Abstractions.Cqrs;

internal static class PersonEndpoints
{
    internal static IEndpointRouteBuilder MapPersonEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/persons")
            .RequireAuthorization()
            .WithTags("Persons");

        group.MapPost("/me/sync", SyncCurrentPerson)
            .WithName("SyncCurrentPerson")
            .WithSummary("Ensure a Person exists for the signed-in account and refresh its profile");

        group.MapGet("/me", GetCurrentPerson)
            .WithName("GetCurrentPerson")
            .WithSummary("Get the Person record for the signed-in account");

        group.MapGet("/me/takeover-requests", ListTakeoverRequests)
            .WithName("ListMyTakeoverRequests")
            .WithSummary("List the managed profiles the signed-in account was asked to take over");

        group.MapPost("/me/takeover-requests/{personId:guid}/accept", AcceptTakeover)
            .WithName("AcceptProfileTakeover")
            .WithSummary("Take over a managed profile with the signed-in account");

        group.MapPost("/me/takeover-requests/{personId:guid}/decline", DeclineTakeover)
            .WithName("DeclineProfileTakeover");

        return app;
    }

    private static async Task<Ok<SyncCurrentPersonResponse>> SyncCurrentPerson(
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var authSubject = user.GetAuthSubject()
            ?? throw new UnauthorizedAccessException("Missing subject claim.");

        var personId = await dispatcher.SendAsync<SyncCurrentPersonCommand, Guid>(
            new SyncCurrentPersonCommand(
                authSubject,
                user.GetDisplayName(),
                user.GetEmail(),
                user.GetPicture()),
            ct);

        return TypedResults.Ok(new SyncCurrentPersonResponse(personId));
    }

    private static async Task<Results<Ok<CurrentPersonDto>, NotFound>> GetCurrentPerson(
        ClaimsPrincipal user,
        IQueryDispatcher dispatcher,
        CancellationToken ct)
    {
        var authSubject = user.GetAuthSubject()
            ?? throw new UnauthorizedAccessException("Missing subject claim.");

        var person = await dispatcher.SendAsync<GetCurrentPersonQuery, CurrentPersonDto?>(
            new GetCurrentPersonQuery(authSubject), ct);

        return person is null ? TypedResults.NotFound() : TypedResults.Ok(person);
    }

    private static async Task<Ok<IReadOnlyList<TakeoverRequestDto>>> ListTakeoverRequests(
        ClaimsPrincipal user, IQueryDispatcher dispatcher, CancellationToken ct)
        => TypedResults.Ok(await dispatcher.SendAsync<ListMyTakeoverRequestsQuery, IReadOnlyList<TakeoverRequestDto>>(
            new ListMyTakeoverRequestsQuery(Subject(user)), ct));

    private static async Task<NoContent> AcceptTakeover(
        Guid personId, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        await dispatcher.SendAsync(new AcceptProfileTakeoverCommand(Subject(user), personId), ct);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> DeclineTakeover(
        Guid personId, ClaimsPrincipal user, ICommandDispatcher dispatcher, CancellationToken ct)
    {
        await dispatcher.SendAsync(new DeclineProfileTakeoverCommand(Subject(user), personId), ct);
        return TypedResults.NoContent();
    }

    private static string Subject(ClaimsPrincipal user)
        => user.GetAuthSubject() ?? throw new UnauthorizedAccessException("Missing subject claim.");
}

internal sealed record SyncCurrentPersonResponse(Guid PersonId);
