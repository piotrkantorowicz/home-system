namespace DietPlanner.Application.EventHandlers;

using System.Globalization;
using DietPlanner.Application.Households;
using DietPlanner.Contracts.Events;
using DietPlanner.Domain.Events;
using DietPlanner.Domain.Repositories;
using Household.Contracts.Interfaces;
using Shared.Abstractions.Cqrs;
using Shared.Abstractions.Messaging;

internal sealed class GoalMilestoneEvaluator(
    IUserProfileRepository userProfileRepository,
    IWeightEntryRepository weightEntryRepository,
    IDietReminderSettingsRepository reminderSettingsRepository,
    IIntegrationEventBus integrationEventBus,
    IHouseholdQueryService persons,
    TimeProvider clock)
    : IDomainEventHandler<WeightEntryAddedDomainEvent>
{
    private const string GoalKind = "WeightTarget";

    public async Task HandleAsync(WeightEntryAddedDomainEvent domainEvent, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(domainEvent);

        var profile = await userProfileRepository.GetByPersonIdAsync(domainEvent.PersonId, ct);
        if (profile is null) return;

        // Runs before the save: a new entry is not queryable yet, a corrected one is and must be left out.
        var sameDay = await weightEntryRepository.GetByPersonAndDateAsync(domainEvent.PersonId, domainEvent.Date, ct);
        var latestOther = await weightEntryRepository.GetLatestByPersonAsync(domainEvent.PersonId, sameDay?.Id, ct);

        var now = clock.GetUtcNow().UtcDateTime;
        if (!profile.TryMarkTargetWeightReached(domainEvent.Date, domainEvent.WeightKg, latestOther, now)) return;

        userProfileRepository.Update(profile);

        // Reached is recorded either way, so switching alerts on later does not report an old target.
        // Without saved settings alerts are on, as DietReminderSettings.Create and the settings form default.
        var settings = await reminderSettingsRepository.GetByPersonIdAsync(domainEvent.PersonId, ct);
        if (settings is { GoalAlertsEnabled: false }) return;

        string? authSubject = await persons.GetAuthSubjectForPersonAsync(domainEvent.PersonId, ct);
        if (authSubject is null) return;

        var integrationEvent = new GoalMilestoneReachedIntegrationEvent(
            EventId: Guid.CreateVersion7(),
            OccurredAt: now,
            UserId: authSubject,
            Locale: await persons.GetMessageLanguageAsync(authSubject, ct),
            GoalKind: GoalKind,
            MilestoneLabel: string.Create(CultureInfo.InvariantCulture, $"Reached target weight of {profile.TargetWeightKg:0.##} kg"),
            Value: profile.TargetWeightKg);

        await integrationEventBus.PublishAsync(integrationEvent, ct);
    }
}
