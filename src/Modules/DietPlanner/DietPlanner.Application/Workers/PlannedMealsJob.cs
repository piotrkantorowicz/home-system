namespace DietPlanner.Application.Workers;

using DietPlanner.Application.Households;
using DietPlanner.Contracts.Events;
using DietPlanner.Domain.Repositories;
using Household.Contracts.Interfaces;
using Microsoft.Extensions.Options;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Messaging;

/// <summary>
/// Tells a person about the meals that another member planned for them. Copying a week plans its meals one request at a
/// time, so the job waits until the planner has been quiet for a while and sends one message for all of them.
/// </summary>
internal sealed class PlannedMealsJob(
    IPlannedMealNoticeRepository notices,
    IIntegrationEventBus bus,
    IUnitOfWork unitOfWork,
    IHouseholdQueryService households,
    IOptions<DietReminderTickServiceOptions> options) : IDietReminderJob
{
    public string Name => "PlannedMealsJob";

    public async Task RunAsync(DateTime nowUtc, CancellationToken ct)
    {
        var settled = await notices.GetSettledAsync(nowUtc.AddSeconds(-options.Value.PlannedMealsQuietSeconds), ct);

        foreach (var group in settled.GroupBy(x => (x.Notice.PersonId, x.Notice.PlannedByPersonId)))
        {
            string? authSubject = await households.GetAuthSubjectForPersonAsync(group.Key.PersonId, ct);
            HouseholdContext? home = authSubject is null ? null : await households.GetHouseholdContextForUserAsync(authSubject, ct);
            string? plannedBy = home?.Members.FirstOrDefault(m => m.PersonId == group.Key.PlannedByPersonId)?.DisplayName;

            // Without a login there is nobody to tell, and a planner who has left the household cannot be named.
            if (authSubject is not null && plannedBy is not null)
            {
                await bus.PublishAsync(new MealsPlannedIntegrationEvent(
                    EventId: Guid.CreateVersion7(),
                    OccurredAt: nowUtc,
                    UserId: authSubject,
                    Locale: await households.GetMessageLanguageAsync(authSubject, ct),
                    PlannedByName: plannedBy,
                    MealCount: group.Count(),
                    FirstDate: group.Min(x => x.MealDate),
                    LastDate: group.Max(x => x.MealDate)), ct);
            }

            foreach (var (notice, _) in group)
                notices.Remove(notice);
            await unitOfWork.CommitAsync(ct);
        }
    }
}
