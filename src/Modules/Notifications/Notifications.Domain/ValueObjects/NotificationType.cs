namespace Notifications.Domain.ValueObjects;

/// <summary>
/// What a notification is about. Selects the template it is rendered with; each value corresponds
/// to one integration event of the module it is about. Stored as text.
/// </summary>
public enum NotificationType
{
    /// <summary>A planned meal is coming up.</summary>
    MealReminder,
    /// <summary>A planned meal was not completed within the grace period.</summary>
    MealMissed,
    /// <summary>Time to drink water.</summary>
    WaterReminder,
    /// <summary>Last week's nutrition figures.</summary>
    WeeklySummary,
    /// <summary>A goal (target weight) was reached.</summary>
    GoalMilestone,
    /// <summary>The person was invited to a household.</summary>
    HouseholdInvitationReceived,
    /// <summary>An invitation the person sent was accepted.</summary>
    HouseholdInvitationAccepted,
    /// <summary>An invitation the person sent was declined.</summary>
    HouseholdInvitationDeclined,
    /// <summary>Another household member planned meals for the person.</summary>
    MealsPlanned,
}
