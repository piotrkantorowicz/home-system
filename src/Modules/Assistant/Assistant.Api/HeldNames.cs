namespace Assistant.Api;

using System.Text.Json;
using Microsoft.Extensions.AI;

/// <summary>
/// Finds the names behind the ids of a held write, so the card can say which wallet, product or person a
/// row changes. A budget category is the one thing that is named by a <c>code</c> instead of an id.
/// The model takes ids from tool results, so the names are read from the same results: nothing is fetched again, and text written by the model is never used as a name.
/// </summary>
internal static class HeldNames
{
    private const string Id = "Id";
    private const string Category = "category";

    /// <summary>Names the ids in <paramref name="arguments"/>.</summary>
    /// <param name="arguments">The arguments of the held write.</param>
    /// <param name="messages">The conversation, oldest first; a later result wins, so a renamed item shows its new name.</param>
    /// <returns>Id to name; an id that no tool result names is left out.</returns>
    public static Dictionary<string, string> For(JsonElement arguments, IEnumerable<ChatMessage> messages)
    {
        HashSet<string> wanted = new(StringComparer.OrdinalIgnoreCase);
        CollectIds(arguments, wanted);

        Dictionary<string, string> found = new(StringComparer.OrdinalIgnoreCase);
        if (wanted.Count == 0)
            return found;

        foreach (FunctionResultContent result in messages.SelectMany(m => m.Contents).OfType<FunctionResultContent>())
        {
            if (Parse(result.Result?.ToString()) is { } json)
                CollectNames(json, wanted, found);
        }

        // Keyed the way the arguments spell the id; the panel looks it up by that text.
        return wanted.Where(found.ContainsKey).ToDictionary(id => id, id => found[id], StringComparer.Ordinal);
    }

    private static void CollectIds(JsonElement element, HashSet<string> ids)
    {
        if (element.ValueKind == JsonValueKind.String && element.TryGetGuid(out _))
            ids.Add(element.GetString()!);
        if (element.ValueKind == JsonValueKind.Object && Text(element, Category) is { } code)
            ids.Add(code);

        foreach (JsonElement child in Children(element))
            CollectIds(child, ids);
    }

    private static void CollectNames(JsonElement element, HashSet<string> wanted, Dictionary<string, string> found)
    {
        if (element.ValueKind == JsonValueKind.Object)
        {
            foreach (JsonProperty property in element.EnumerateObject())
            {
                if (property.Value.ValueKind != JsonValueKind.String || property.Value.GetString() is not { } id || !wanted.Contains(id))
                    continue;

                // A built-in category without a name of its own has its code as its name. The panel translates that one.
                if (property.Name == "code" && Text(element, "name") == id)
                    found.Remove(id);
                else if (NameBeside(element, property.Name) is { } name)
                    found[id] = name;
            }
        }

        foreach (JsonElement child in Children(element))
            CollectNames(child, wanted, found);
    }

    // The tools name things in a few ways: id + name, productId + productName, slotId + slot,
    // paidByPersonId + paidByDisplayName, ownerPersonId + ownerName, personId + displayName or
    // personDisplayName, and accountId or personId + name.
    private static string? NameBeside(JsonElement item, string idProperty)
    {
        const string person = "Person";
        if (idProperty is "id" or "code")
            return Text(item, "name");
        if (!idProperty.EndsWith(Id, StringComparison.Ordinal))
            return null;

        string subject = idProperty[..^Id.Length];
        if (subject == "person")
            return Text(item, "displayName") ?? Text(item, "personDisplayName") ?? Text(item, "personName") ?? OwnName(item);
        if (subject.EndsWith(person, StringComparison.Ordinal))
            return Text(item, $"{subject[..^person.Length]}DisplayName") ?? Text(item, $"{subject[..^person.Length]}Name");

        return Text(item, $"{subject}Name") ?? Text(item, subject) ?? OwnName(item);
    }

    // With an id of its own the object's name belongs to that id, not to the one asked about.
    private static string? OwnName(JsonElement item) => item.TryGetProperty("id", out _) ? null : Text(item, "name");

    private static string? Text(JsonElement item, string property)
        => item.TryGetProperty(property, out JsonElement value) && value.ValueKind == JsonValueKind.String
            && value.GetString() is { } text && !string.IsNullOrWhiteSpace(text)
            ? text
            : null;

    private static IEnumerable<JsonElement> Children(JsonElement element) => element.ValueKind switch
    {
        JsonValueKind.Object => element.EnumerateObject().Select(p => p.Value),
        JsonValueKind.Array => element.EnumerateArray(),
        _ => [],
    };

    // A result is plain text when the tool failed or the user cancelled.
    private static JsonElement? Parse(string? text)
    {
        try
        {
            return text is null ? null : JsonElement.Parse(text);
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
