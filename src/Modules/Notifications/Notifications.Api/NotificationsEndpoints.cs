namespace Notifications.Api;

using System.Security.Claims;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using Notifications.Api.SignalR;
using Notifications.Application.Commands.BulkMarkNotificationsRead;
using Notifications.Application.Commands.MarkNotificationRead;
using Notifications.Application.Queries.GetUnreadCount;
using Notifications.Application.Queries.ListNotifications;
using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;

/// <summary>Endpoints for the notification inbox (<c>/api/notifications</c>) and the SignalR hub (<c>/hubs/notifications</c>).</summary>
public static class NotificationsEndpoints
{
    /// <summary>Maps list, unread count, mark-read (single and bulk) and the hub; all require an authenticated user.</summary>
    /// <param name="app">The host route builder.</param>
    /// <returns><paramref name="app"/> for chaining.</returns>
    public static IEndpointRouteBuilder MapNotificationsEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/notifications")
            .RequireAuthorization()
            .WithTags("Notifications");

        group.MapGet("/", ListNotifications).WithName("ListNotifications");
        group.MapPost("/{id:guid}/read", MarkRead).WithName("MarkNotificationRead");
        group.MapPost("/read", BulkMarkRead).WithName("BulkMarkNotificationsRead");
        group.MapGet("/unread-count", GetUnreadCount).WithName("GetNotificationsUnreadCount");

        // A connection lasts as long as the token it was opened with. The client connects again with a fresh one,
        // and the hub then sends what was not acknowledged.
        app.MapHub<NotificationsHub>("/hubs/notifications", options => options.CloseOnAuthenticationExpiration = true)
            .RequireAuthorization();

        return app;
    }

    /// <summary>
    /// Body of bulk mark-read.
    /// </summary>
    /// <param name="Ids">The notifications to mark read.</param>
    public sealed record BulkMarkReadRequest(IReadOnlyCollection<Guid> Ids);

    private static async Task<Ok<PagedList<NotificationDto>>> ListNotifications(
        ClaimsPrincipal user,
        HttpContext context,
        IQueryDispatcher dispatcher,
        CancellationToken ct,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20)
    {
        var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? throw new UnauthorizedAccessException("Missing user identifier claim.");

        var result = await dispatcher.SendAsync<ListNotificationsQuery, PagedList<NotificationDto>>(
            new ListNotificationsQuery(userId, page, pageSize,
                context.Request.Headers.AcceptLanguage.ToString().StartsWith("pl", StringComparison.OrdinalIgnoreCase) ? "pl" : "en"), ct);

        return TypedResults.Ok(result);
    }

    private static async Task<NoContent> MarkRead(
        Guid id,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? throw new UnauthorizedAccessException("Missing user identifier claim.");

        await dispatcher.SendAsync(new MarkNotificationReadCommand(id, userId), ct);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> BulkMarkRead(
        BulkMarkReadRequest request,
        ClaimsPrincipal user,
        ICommandDispatcher dispatcher,
        CancellationToken ct)
    {
        var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? throw new UnauthorizedAccessException("Missing user identifier claim.");

        await dispatcher.SendAsync(
            new BulkMarkNotificationsReadCommand(request.Ids, userId), ct);

        return TypedResults.NoContent();
    }

    private static async Task<Ok<UnreadCountDto>> GetUnreadCount(
        ClaimsPrincipal user,
        IQueryDispatcher dispatcher,
        CancellationToken ct)
    {
        var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? throw new UnauthorizedAccessException("Missing user identifier claim.");

        var result = await dispatcher.SendAsync<GetUnreadCountQuery, UnreadCountDto>(
            new GetUnreadCountQuery(userId), ct);

        return TypedResults.Ok(result);
    }
}
