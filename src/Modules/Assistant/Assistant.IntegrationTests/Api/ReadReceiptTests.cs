namespace Assistant.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Assistant.IntegrationTests.Infrastructure;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;

/// <summary>#1436 — one receipt photo in, checked fields out; nothing is recorded, stored or logged.</summary>
public sealed class ReadReceiptTests(AssistantDatabaseFixture databases) : IClassFixture<AssistantDatabaseFixture>, IDisposable
{
    private const string Url = "/api/assistant/receipts";

    // Smallest bytes that pass the JPEG signature check; the scripted model never decodes them.
    private static readonly byte[] Photo = [0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, (byte)'J', (byte)'F', (byte)'I', (byte)'F'];

    private readonly AssistantApiFactory _factory = new(databases);

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>The fields come back as read; the model gets the photo and the categories once, no tools, and no expense appears.</summary>
    [Fact]
    public async Task ReadReceipt_ReadablePhoto_ReturnsFieldsAndRecordsNothing()
    {
        var me = await BudgetOwnerAsync(_factory);
        _factory.Model.Answers(Answer());

        JsonElement receipt = await ReadAsync(me);

        Text(receipt, "total").ShouldBe("42.50");
        Text(receipt, "occurredOn").ShouldBe("2026-10-27");
        Text(receipt, "merchant").ShouldBe("Corner Shop");
        Text(receipt, "category").ShouldBe("Groceries");
        Text(receipt, "foreignCurrency").ShouldBeNull();

        (IReadOnlyList<ChatMessage> messages, ChatOptions? options) = _factory.Model.Calls.ShouldHaveSingleItem();
        messages.SelectMany(m => m.Contents).OfType<DataContent>().ShouldHaveSingleItem().Data.ToArray().ShouldBe(Photo);
        messages[0].Role.ShouldBe(ChatRole.System);
        messages[0].Text.ShouldContain("\"Groceries\"");
        (options!.Tools ?? []).ShouldBeEmpty();
        options.ResponseFormat.ShouldBeOfType<ChatResponseFormatJson>().Schema.ShouldNotBeNull();

        JsonElement expenses = await me.GetFromJsonAsync<JsonElement>("/api/budget/expenses", Ct);
        expenses.GetProperty("totalCount").GetInt32().ShouldBe(0);
    }

    /// <summary>Each value that breaks its rule is returned empty, and the other fields stay.</summary>
    /// <param name="field">The field of the model's answer to replace.</param>
    /// <param name="value">The value the model gives.</param>
    [Theory]
    [InlineData("total", "0.00")]
    [InlineData("total", "-5.00")]
    [InlineData("total", "42,50")]
    [InlineData("total", "1 234.50")]
    [InlineData("total", "42.505")]
    [InlineData("total", "12345678901.00")]
    [InlineData("total", null)]
    [InlineData("occurredOn", "2026-02-30")]
    [InlineData("occurredOn", "27.10.2026")]
    [InlineData("occurredOn", null)]
    [InlineData("merchant", "   ")]
    [InlineData("merchant", "Shop\0")]
    [InlineData("merchant", "123456789012345678901234567890123456789012345678901234567890123456789012345678901")]
    [InlineData("category", "Yachts")]
    [InlineData("category", "groceries")]
    public async Task ReadReceipt_InvalidField_IsEmptyAndOthersStay(string field, string? value)
    {
        var me = await BudgetOwnerAsync(_factory);
        _factory.Model.Answers(Answer((field, value)));

        JsonElement receipt = await ReadAsync(me);

        string[] fields = ["total", "occurredOn", "merchant", "category"];
        fields.Where(f => Text(receipt, f) is null).ShouldBe([field]);
    }

    /// <summary>A receipt in another currency has no total and names the currency; one that shows no currency keeps its total.</summary>
    /// <param name="currency">The currency the model read.</param>
    /// <param name="total">The expected total.</param>
    /// <param name="foreign">The expected foreign currency.</param>
    [Theory]
    [InlineData("EUR", null, "EUR")]
    [InlineData("a note to the user", null, null)]
    [InlineData(null, "42.50", null)]
    public async Task ReadReceipt_Currency_DecidesTheTotal(string? currency, string? total, string? foreign)
    {
        var me = await BudgetOwnerAsync(_factory);
        _factory.Model.Answers(Answer(("currency", currency)));

        JsonElement receipt = await ReadAsync(me);

        Text(receipt, "total").ShouldBe(total);
        Text(receipt, "foreignCurrency").ShouldBe(foreign);
        Text(receipt, "merchant").ShouldBe("Corner Shop");
    }

    /// <summary>An answer that is not the expected JSON is an unreadable receipt: every field is empty.</summary>
    /// <param name="answer">The model's text.</param>
    [Theory]
    [InlineData("I cannot read this photo.")]
    [InlineData("{\"total\":\"42.50\",\"curr")]
    [InlineData("{\"total\":42.5}")]
    [InlineData("null")]
    [InlineData("")]
    public async Task ReadReceipt_UnreadableAnswer_ReturnsEmptyFields(string answer)
    {
        var me = await BudgetOwnerAsync(_factory);
        _factory.Model.Answers(answer);

        JsonElement receipt = await ReadAsync(me);

        receipt.EnumerateObject().ShouldAllBe(p => p.Value.ValueKind == JsonValueKind.Null);
    }

    /// <summary>A refused or cut-off answer is not trusted, even when it parses.</summary>
    /// <param name="reason">Why the model stopped.</param>
    [Theory]
    [InlineData("content_filter")]
    [InlineData("length")]
    public async Task ReadReceipt_RefusedOrCutOff_ReturnsEmptyFields(string reason)
    {
        var me = await BudgetOwnerAsync(_factory);
        _factory.Model.Answers(Answer(), finishReason: new ChatFinishReason(reason));

        JsonElement receipt = await ReadAsync(me);

        receipt.EnumerateObject().ShouldAllBe(p => p.Value.ValueKind == JsonValueKind.Null);
    }

    /// <summary>A category the household added is accepted by its code; an archived one is not offered and not accepted.</summary>
    [Fact]
    public async Task ReadReceipt_HouseholdCategories_OnlyActiveOnesAreAccepted()
    {
        var me = await BudgetOwnerAsync(_factory);
        HttpResponseMessage created = await me.PostAsJsonAsync("/api/budget/categories", new { name = "Garden", icon = "paw-print", colour = "teal" }, Ct);
        created.StatusCode.ShouldBe(HttpStatusCode.Created, await created.Content.ReadAsStringAsync(Ct));
        string code = (await created.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("code").GetString()!;
        _factory.Model.Answers(Answer(("category", code)));
        _factory.Model.Answers(Answer(("category", code)));

        string? active = Text(await ReadAsync(me), "category");
        (await me.PostAsJsonAsync($"/api/budget/categories/{code}/archive", new { expectedRevision = 1 }, Ct)).EnsureSuccessStatusCode();
        string? archived = Text(await ReadAsync(me), "category");

        active.ShouldBe(code);
        archived.ShouldBeNull();
        _factory.Model.Calls.Last().Messages[0].Text.ShouldNotContain(code);
    }

    /// <summary>Without budget access, a household or a budget the request is refused and the model is not called.</summary>
    /// <param name="case">Who asks.</param>
    /// <param name="expected">The expected status.</param>
    [Theory]
    [InlineData("guest", HttpStatusCode.Forbidden)]
    [InlineData("no-household", HttpStatusCode.NotFound)]
    [InlineData("no-budget", HttpStatusCode.NotFound)]
    public async Task ReadReceipt_WithoutBudget_IsRefusedWithoutCallingModel(string @case, HttpStatusCode expected)
    {
        HttpClient me = @case switch
        {
            "guest" => await GuestAsync(),
            "no-budget" => await _factory.HouseholdOwnerAsync(),
            _ => await PersonAsync(),
        };

        HttpResponseMessage response = await PostAsync(me);

        response.StatusCode.ShouldBe(expected, await response.Content.ReadAsStringAsync(Ct));
        _factory.Model.Calls.ShouldBeEmpty();
    }

    /// <summary>The photo is checked like a chat attachment, before the model is called.</summary>
    /// <param name="mediaType">The declared type.</param>
    /// <param name="data">The data sent.</param>
    /// <param name="error">Part of the readable message.</param>
    [Theory]
    [InlineData("image/gif", "/9j/4AAQSkZJRg==", "JPEG, PNG or WebP")]
    [InlineData("image/png", "/9j/4AAQSkZJRg==", "could not be read")]
    [InlineData("image/jpeg", "not base64!", "could not be read")]
    [InlineData(null, null, "JPEG, PNG or WebP")]
    [InlineData("image/jpeg", null, "JPEG, PNG or WebP")]
    public async Task ReadReceipt_BadPhoto_Returns400WithoutCallingModel(string? mediaType, string? data, string error)
    {
        var me = await BudgetOwnerAsync(_factory);

        HttpResponseMessage response = await me.PostAsJsonAsync(Url, new { mediaType, data }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain(error);
        _factory.Model.Calls.ShouldBeEmpty();
    }

    /// <summary>A text-only deployment refuses the photo with the chat's message; with the assistant off there is no route.</summary>
    /// <param name="setting">The switch to turn off.</param>
    /// <param name="expected">The expected status.</param>
    [Theory]
    [InlineData("Assistant:ImagesEnabled", HttpStatusCode.BadRequest)]
    [InlineData("Assistant:Enabled", HttpStatusCode.NotFound)]
    public async Task ReadReceipt_SwitchedOff_SaysSo(string setting, HttpStatusCode expected)
    {
        using var factory = new AssistantApiFactory(databases, new Dictionary<string, string?> { [setting] = "false" });
        var me = await BudgetOwnerAsync(factory);

        HttpResponseMessage response = await PostAsync(me);

        response.StatusCode.ShouldBe(expected);
        if (expected == HttpStatusCode.BadRequest)
            (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("does not accept images");
        factory.Model.Calls.ShouldBeEmpty();
    }

    /// <summary>Photos and chat share the daily allowance, also when the photo's call failed half way.</summary>
    /// <param name="fails">Whether the provider drops the connection after reporting its usage.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ReadReceipt_TokensCount_TowardsTheDailyAllowance(bool fails)
    {
        using var factory = new AssistantApiFactory(databases, new Dictionary<string, string?> { ["Assistant:DailyTokenBudget"] = "100" });
        var me = await BudgetOwnerAsync(factory);
        if (fails)
            factory.Model.FailsAfterStreaming(Answer());
        else
            factory.Model.Answers(Answer());

        HttpResponseMessage first = await PostAsync(me);
        HttpResponseMessage photo = await PostAsync(me);
        HttpResponseMessage chat = await me.PostAsJsonAsync("/api/assistant/messages", new { message = "Hi" }, Ct);

        first.StatusCode.ShouldBe(fails ? HttpStatusCode.ServiceUnavailable : HttpStatusCode.OK);
        await ShouldRefuseAsync(photo, "daily_budget");
        await ShouldRefuseAsync(chat, "daily_budget");
        factory.Model.Calls.Count.ShouldBe(1);
    }

    /// <summary>A photo is one request towards the requests per minute.</summary>
    [Fact]
    public async Task ReadReceipt_OverRequestRate_Returns429UntilNextMinute()
    {
        using var factory = new AssistantApiFactory(databases, new Dictionary<string, string?> { ["Assistant:RequestsPerMinute"] = "1" });
        var me = await BudgetOwnerAsync(factory);
        (await PostAsync(me)).StatusCode.ShouldBe(HttpStatusCode.OK);

        HttpResponseMessage refused = await PostAsync(me);
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        HttpResponseMessage later = await PostAsync(me);

        await ShouldRefuseAsync(refused, "request_rate");
        later.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>Neither the photo nor what was read from it reaches a log record or a span, in success and in failure.</summary>
    /// <param name="fails">Whether the provider fails after it answered.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ReadReceipt_PhotoAndText_AreNotLoggedOrTraced(bool fails)
    {
        using var spans = new SpanProbe();
        var me = spans.Trace(await BudgetOwnerAsync(_factory));
        string merchant = $"Shop {Guid.CreateVersion7():N}";
        string answer = Answer(("merchant", merchant));
        if (fails)
            _factory.Model.FailsAfterStreaming(answer);
        else
            _factory.Model.Answers(answer);

        await PostAsync(me);

        IReadOnlyList<FakeLogRecord> log = _factory.Services.GetFakeLogCollector().GetSnapshot();
        log.ShouldContain(r => r.Message.StartsWith("Receipt reading used 100 input", StringComparison.Ordinal));
        spans.Spans.ShouldContain(a => a.GetTagItem("gen_ai.operation.name") as string == "chat");
        IEnumerable<string> written =
        [
            .. log.Select(r => $"{r.Message} {r.Exception} {string.Join(' ', r.StructuredState ?? [])}"),
            .. spans.Spans.SelectMany(a => a.TagObjects).Select(t => $"{t.Value}"),
            .. spans.Spans.SelectMany(a => a.Events).SelectMany(e => e.Tags).Select(t => $"{t.Value}"),
        ];
        foreach (string text in new[] { merchant, Convert.ToBase64String(Photo) })
            written.ShouldAllBe(w => !w.Contains(text, StringComparison.Ordinal));
    }

    /// <summary>The reader names a failure by its type only, because a provider's message can quote the request.</summary>
    [Fact]
    public async Task ReadReceipt_ProviderFails_LogsTheTypeOnly()
    {
        var me = await BudgetOwnerAsync(_factory);
        string quoted = $"{Guid.CreateVersion7():N}";
        _factory.Model.FailsAfterStreaming(Answer(), $"bad request: {quoted}");

        (await PostAsync(me)).StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);

        FakeLogRecord failure = _factory.Services.GetFakeLogCollector().GetSnapshot()
            .Single(r => r.Category?.EndsWith("ReceiptReader", StringComparison.Ordinal) == true && r.Level == LogLevel.Error);
        failure.Message.ShouldBe("Receipt reading failed: HttpRequestException");
        failure.Exception.ShouldBeNull();
    }

    /// <summary>An OpenAI-compatible provider gets the configured cap on the answer; its client has no default of its own.</summary>
    /// <param name="provider">Configured provider.</param>
    [Theory]
    [InlineData("OpenAI")]
    [InlineData("XAI")]
    public async Task ReadReceipt_OpenAICompatibleProvider_SendsTheOutputCap(string provider)
    {
        using var factory = new AssistantApiFactory(
            databases,
            new Dictionary<string, string?> { ["Assistant:Provider"] = provider, ["Assistant:Model"] = "test-model", ["Assistant:MaxOutputTokens"] = "777" },
            realProvider: true);
        var me = await BudgetOwnerAsync(factory);

        (await PostAsync(me)).StatusCode.ShouldBe(HttpStatusCode.OK);

        JsonElement.Parse(factory.Provider.Requests.ShouldHaveSingleItem().Body).GetProperty("max_completion_tokens").GetInt32().ShouldBe(777);
    }

    /// <summary>Anthropic gets the photo as an image block and the schema as its output format.</summary>
    [Fact]
    public async Task ReadReceipt_AnthropicProvider_SendsImageAndOutputSchema()
    {
        using var factory = new AssistantApiFactory(databases, realProvider: true);
        var me = await BudgetOwnerAsync(factory);
        factory.Provider.AnthropicAnswers(Answer());

        JsonElement receipt = await ReadAsync(me);

        Text(receipt, "total").ShouldBe("42.50");
        JsonElement body = JsonElement.Parse(factory.Provider.Requests.ShouldHaveSingleItem().Body);
        JsonElement format = body.GetProperty("output_config").GetProperty("format");
        format.GetProperty("type").GetString().ShouldBe("json_schema");
        format.GetProperty("schema").GetProperty("additionalProperties").GetBoolean().ShouldBeFalse();
        format.GetProperty("schema").GetProperty("required").GetArrayLength().ShouldBe(5);
        body.GetProperty("messages")[0].GetProperty("content")[0].GetProperty("type").GetString().ShouldBe("image");
    }

    /// <inheritdoc />
    public void Dispose() => _factory.Dispose();

    private static string Answer(params (string Field, string? Value)[] changes)
    {
        Dictionary<string, string?> answer = new()
        {
            ["total"] = "42.50",
            ["currency"] = "PLN",
            ["occurredOn"] = "2026-10-27",
            ["merchant"] = "Corner Shop",
            ["category"] = "Groceries",
        };
        foreach ((string field, string? value) in changes)
            answer[field] = value;
        return JsonSerializer.Serialize(answer);
    }

    private static string? Text(JsonElement receipt, string field) => receipt.GetProperty(field).GetString();

    private static Task<HttpResponseMessage> PostAsync(HttpClient client)
        => client.PostAsJsonAsync(Url, new { mediaType = "image/jpeg", data = Convert.ToBase64String(Photo) }, Ct);

    private static async Task<JsonElement> ReadAsync(HttpClient client)
    {
        HttpResponseMessage response = await PostAsync(client);
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync(Ct));
        return await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
    }

    private static async Task ShouldRefuseAsync(HttpResponseMessage response, string reason)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        (await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("reason").GetString().ShouldBe(reason);
    }

    private static async Task<HttpClient> BudgetOwnerAsync(AssistantApiFactory factory)
    {
        var me = await factory.HouseholdOwnerAsync();
        await AssistantApiFactory.CreateEnvelopeAsync(me);
        return me;
    }

    private async Task<HttpClient> PersonAsync()
    {
        var person = _factory.CreateClientFor($"{Guid.CreateVersion7():N}");
        (await person.PostAsync("/api/persons/me/sync", null, Ct)).EnsureSuccessStatusCode();
        return person;
    }

    private async Task<HttpClient> GuestAsync()
    {
        var owner = await BudgetOwnerAsync(_factory);
        var guest = await PersonAsync();
        JsonElement household = await owner.GetFromJsonAsync<JsonElement>("/api/households/me", Ct);
        JsonElement person = await guest.GetFromJsonAsync<JsonElement>("/api/persons/me", Ct);
        HttpResponseMessage invited = await owner.PostAsJsonAsync(
            $"/api/households/{household.GetProperty("id").GetGuid()}/invitations", new { email = person.GetProperty("email").GetString(), role = "Guest" }, Ct);
        invited.EnsureSuccessStatusCode();
        Guid invitation = (await invited.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("invitationId").GetGuid();
        (await guest.PostAsync($"/api/households/invitations/{invitation}/accept", null, Ct)).EnsureSuccessStatusCode();
        return guest;
    }
}
