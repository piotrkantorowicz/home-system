namespace Notifications.Infrastructure.Queries;

using System.Globalization;
using System.Text.Json;
using Notifications.Application.Queries.ListNotifications;
using Notifications.Application.Templates;
using Notifications.Domain.ValueObjects;
using Notifications.Infrastructure.Dispatching;

internal sealed class NotificationTextLocalizer(INotificationTemplateRegistry templates)
{
    public NotificationDto Localize(NotificationListRow row, string locale)
    {
        // English too: a message is stored in the language of the account when it was sent, which can have changed.
        if (locale is not ("en" or "pl") || !Enum.TryParse(row.Type, out NotificationType type))
            return Original(row);

        try
        {
            using var document = JsonDocument.Parse(row.Payload);
            var payload = document.RootElement;
            Dictionary<string, string> values = [];

            switch (type)
            {
                case NotificationType.MealReminder:
                case NotificationType.MealMissed:
                    if (!payload.TryGetProperty("MealSlotName", out var slot)
                        || !payload.TryGetProperty("PlannedAt", out var plannedAt)
                        || !DateTimeOffset.TryParse(plannedAt.GetString(), CultureInfo.InvariantCulture,
                            DateTimeStyles.None, out var time))
                        return Original(row);
                    values["MealSlotName"] = slot.GetString() ?? string.Empty;
                    values["PlannedAt"] = time.ToString("HH:mm", CultureInfo.InvariantCulture);
                    break;
                case NotificationType.WeeklySummary:
                    if (!TryCopy(payload, values, "TotalKcal", "TargetKcal", "MealsCompleted", "MealsPlanned"))
                        return Original(row);
                    break;
                case NotificationType.HouseholdInvitationReceived:
                    if (!TryCopy(payload, values, "HouseholdName", "InvitedByName")) return Original(row);
                    break;
                case NotificationType.HouseholdInvitationAccepted:
                case NotificationType.HouseholdInvitationDeclined:
                    if (!TryCopy(payload, values, "HouseholdName", "InviteeName")) return Original(row);
                    break;
                case NotificationType.MealsPlanned:
                    if (!TryCopy(payload, values, "PlannedByName", "MealCount")
                        || !TryGetDay(payload, "FirstDate", out var first)
                        || !TryGetDay(payload, "LastDate", out var last))
                        return Original(row);
                    values["Dates"] = MessageDates.Range(first, last, locale);
                    break;
                case NotificationType.GoalMilestone:
                    // The English text is the label; the Polish one is built from the number.
                    if (locale == "en")
                    {
                        if (!TryCopy(payload, values, "MilestoneLabel")) return Original(row);
                    }
                    else
                    {
                        if (!payload.TryGetProperty("Value", out var target)) return Original(row);
                        values["TargetWeightKg"] = MessageNumbers.Write(target.GetDecimal(), locale);
                    }
                    break;
                case NotificationType.WaterReminder:
                    break;
                default:
                    return Original(row);
            }

            var template = templates.Resolve(type, locale);
            return new NotificationDto(row.Id, row.Type,
                PlaceholderRenderer.Render(template.TitleFormat, values),
                PlaceholderRenderer.Render(template.BodyFormat, values), row.CreatedAt, row.ReadAt);
        }
        catch (JsonException)
        {
            return Original(row);
        }
        catch (InvalidOperationException)
        {
            return Original(row);
        }
    }

    private static bool TryCopy(JsonElement payload, Dictionary<string, string> values, params ReadOnlySpan<string> names)
    {
        foreach (var name in names)
        {
            if (!payload.TryGetProperty(name, out var value)) return false;
            values[name] = value.ToString();
        }

        return true;
    }

    private static bool TryGetDay(JsonElement payload, string name, out DateOnly day)
    {
        day = default;
        return payload.TryGetProperty(name, out var value)
            && DateOnly.TryParseExact(value.GetString(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out day);
    }

    private static NotificationDto Original(NotificationListRow row)
        => new(row.Id, row.Type, row.Title, row.Body, row.CreatedAt, row.ReadAt);
}
