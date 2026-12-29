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
                    foreach (var name in new[] { "TotalKcal", "TargetKcal", "MealsCompleted", "MealsPlanned" })
                    {
                        if (!payload.TryGetProperty(name, out var value)) return Original(row);
                        values[name] = value.ToString();
                    }
                    break;
                case NotificationType.GoalMilestone:
                    // The English text is the label; the Polish one is built from the number.
                    var (placeholder, property) = locale == "en"
                        ? ("MilestoneLabel", "MilestoneLabel")
                        : ("TargetWeightKg", "Value");
                    if (!payload.TryGetProperty(property, out var milestone)) return Original(row);
                    values[placeholder] = milestone.ToString();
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

    private static NotificationDto Original(NotificationListRow row)
        => new(row.Id, row.Type, row.Title, row.Body, row.CreatedAt, row.ReadAt);
}
