namespace Assistant.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Net.ServerSentEvents;
using System.Text.Json;
using System.Text.Json.Nodes;
using Assistant.IntegrationTests.Infrastructure;
using Microsoft.Extensions.AI;

/// <summary>#648 — every write is held as a pending action and runs only on the user's Confirm.</summary>
public sealed class AssistantWritesTests(AssistantDatabaseFixture databases) : IClassFixture<AssistantDatabaseFixture>, IDisposable
{
    private readonly AssistantApiFactory _factory = new(databases);
    private readonly string _tag = Guid.CreateVersion7().ToString("N")[^8..];

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>A write the model calls is streamed as a pending action and the turn stops; nothing is written.</summary>
    [Fact]
    public async Task SendMessage_WriteToolCall_IsHeldAndWritesNothing()
    {
        var me = await _factory.HouseholdOwnerAsync();
        _factory.Model.CallsTool("create_wallet", Wallet($"Held {_tag}"));

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Create a wallet" });

        events.Select(e => e.EventType).ShouldBe(["pending_action", "history", "usage", "done"]);
        JsonElement action = Data(events, "pending_action");
        action.GetProperty("name").GetString().ShouldBe("create_wallet");
        action.GetProperty("arguments").GetProperty("name").GetString().ShouldBe($"Held {_tag}");
        action.GetProperty("destructive").GetBoolean().ShouldBeFalse();
        _factory.Model.Calls.Count.ShouldBe(1);
        _factory.Model.Calls.Single().Options!.Tools!.Select(t => t.Name).ShouldContain("create_wallet");
        (await me.GetStringAsync("/api/investments/wallets", Ct)).ShouldNotContain($"Held {_tag}");
    }

    /// <summary>Confirm runs exactly the held arguments, answers the held call and lets the model continue.</summary>
    [Fact]
    public async Task Confirm_HeldWrite_RunsItAndContinues()
    {
        var me = await _factory.HouseholdOwnerAsync();
        (string token, JsonElement history) = await HoldAsync(me, $"Confirmed {_tag}");
        _factory.Model.Answers("Your wallet is ready.");

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { confirm = token, messages = history });

        events.Select(e => e.EventType).ShouldBe(["tool_call", "tool_result", "text", "history", "usage", "done"]);
        Data(events, "tool_result").GetProperty("ok").GetBoolean().ShouldBeTrue();
        (await me.GetStringAsync("/api/investments/wallets", Ct)).ShouldContain($"Confirmed {_tag}");
        FunctionResultContent answer = _factory.Model.Calls.Last().Messages.SelectMany(m => m.Contents).OfType<FunctionResultContent>().Last();
        answer.CallId.ShouldBe(HeldCallId(history));
        answer.Result!.ToString()!.ShouldContain($"Confirmed {_tag}");
    }

    /// <summary>#948 — a confirmed write that fails says why, as a code, on its own result.</summary>
    [Fact]
    public async Task Confirm_InvalidWrite_SendsReasonCode()
    {
        var me = await _factory.HouseholdOwnerAsync();
        Dictionary<string, object?> wallet = Wallet($"Invalid {_tag}");
        wallet["currency"] = "NOPE";
        _factory.Model.CallsTool("create_wallet", wallet);
        List<SseItem<string>> held = await AssistantApiFactory.SendAsync(me, new { message = "Create a wallet" });
        _factory.Model.Answers("That currency does not exist.");

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new
        {
            confirm = Data(held, "pending_action").GetProperty("token").GetString(),
            messages = Data(held, "history").GetProperty("messages"),
        });

        JsonElement result = Data(events, "tool_result");
        result.GetProperty("ok").GetBoolean().ShouldBeFalse();
        result.GetProperty("reason").GetString().ShouldBe("invalid");
        result.ToString().ShouldNotContain("NOPE");
    }

    /// <summary>Thinking that came with the held call is left out of stored history but sent back before the call on confirm.</summary>
    [Fact]
    public async Task Confirm_HeldWriteWithReasoning_SendsReasoningBeforeTheCall()
    {
        var me = await _factory.HouseholdOwnerAsync();
        _factory.Model.ThinksThenCallsTool($"thought {_tag}", "create_wallet", Wallet($"Reasoned {_tag}"));
        List<SseItem<string>> held = await AssistantApiFactory.SendAsync(me, new { message = "Create a wallet" });
        JsonElement history = Data(held, "history").GetProperty("messages");
        history.ToString().ShouldNotContain($"thought {_tag}");
        _factory.Model.Answers("Your wallet is ready.");

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(
            me, new { confirm = Data(held, "pending_action").GetProperty("token").GetString(), messages = history });

        ChatMessage call = _factory.Model.Calls.Last().Messages.Single(m => m.Contents.OfType<FunctionCallContent>().Any());
        call.Contents[0].ShouldBeOfType<TextReasoningContent>().Text.ShouldBe($"thought {_tag}");
        Data(events, "history").GetProperty("messages").ToString().ShouldNotContain($"thought {_tag}");
    }

    /// <summary>#1388 — after a read in the same turn, confirm and cancel resend exactly what the model saw when it proposed the write.</summary>
    /// <param name="decision">Which button was pressed.</param>
    [Theory]
    [InlineData("confirm")]
    [InlineData("cancel")]
    public async Task Decide_AfterReadsInTheSameTurn_ResendsTheSamePrefixWithReasoning(string decision)
    {
        var me = await _factory.HouseholdOwnerAsync();
        await AssistantApiFactory.CreateWalletAsync(me, $"Żółty {_tag}");
        _factory.Model.ThinksThenCallsTool($"first {_tag}", "list_wallets");
        _factory.Model.ThinksThenCallsTool($"second {_tag}", "list_wallets");
        List<SseItem<string>> held = await HoldThinkingAsync(me, new { message = "Create a wallet" });

        List<ChatMessage> sent = await DecideAsync(me, held, decision, Data(held, "history").GetProperty("messages"));

        SentBeforeHeldCall(sent).ShouldBe(SentWhenHeld());
        HeldReasoning(sent).ShouldBe([$"held {_tag}"]);
    }

    /// <summary>
    /// #1388 — the same on the wire: the request body the Anthropic client builds after the decision repeats the body
    /// it built when the write was held, then the held call with its signed thinking.
    /// </summary>
    /// <param name="decision">Which button was pressed.</param>
    [Theory]
    [InlineData("confirm")]
    [InlineData("cancel")]
    public async Task Decide_AnthropicClient_RepeatsTheHeldRequestBody(string decision)
    {
        using var factory = new AssistantApiFactory(databases, realProvider: true);
        var me = await factory.HouseholdOwnerAsync();
        await AssistantApiFactory.CreateWalletAsync(me, $"Żółty \"{_tag}\"");
        factory.Provider.AnthropicThinksThenCallsTool("first", "list_wallets", new());
        factory.Provider.AnthropicThinksThenCallsTool("held", "create_wallet", Wallet($"Held {_tag}"));
        factory.Provider.AnthropicAnswers("Done.");
        List<SseItem<string>> held = await AssistantApiFactory.SendAsync(me, new { message = "Create a wallet" });

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new Dictionary<string, object?>
        {
            [decision] = Data(held, "pending_action").GetProperty("token").GetString(),
            ["messages"] = Data(held, "history").GetProperty("messages"),
        });

        Data(events, "text").GetProperty("text").GetString().ShouldBe("Done.");
        JsonNode[] bodies = [.. factory.Provider.Requests.Select(r => JsonNode.Parse(r.Body)!)];
        bodies.Length.ShouldBe(3);
        JsonArray before = bodies[1]["messages"]!.AsArray(), after = bodies[2]["messages"]!.AsArray();
        Compared(bodies[2]["tools"]!).ShouldBe(Compared(bodies[1]["tools"]!));
        Compared(bodies[2]["system"]!).ShouldBe(Compared(bodies[1]["system"]!));
        after.Count.ShouldBe(before.Count + 2);
        after.Take(before.Count).Select(m => Compared(m!)).ShouldBe(before.Select(m => Compared(m!)));
        JsonArray call = after[before.Count]!["content"]!.AsArray();
        call.Select(block => block!["type"]!.GetValue<string>()).ShouldBe(["thinking", "tool_use"]);
        call[0]!["thinking"]!.GetValue<string>().ShouldBe("held");
        call[0]!["signature"]!.GetValue<string>().ShouldBe("signature of held");
    }

    /// <summary>#1388 — older turns are cut at the same place on confirm, although the held turn has grown the history past the allowance.</summary>
    /// <param name="decision">Which button was pressed.</param>
    [Theory]
    [InlineData("confirm")]
    [InlineData("cancel")]
    public async Task Decide_WhenOlderHistoryIsCut_CutsAtTheSamePlace(string decision)
    {
        using var factory = new AssistantApiFactory(databases, new Dictionary<string, string?> { ["Assistant:MaxHistoryTokens"] = "150" });
        var me = await factory.HouseholdOwnerAsync();
        await AssistantApiFactory.CreateWalletAsync(me, $"Listed {_tag}");
        ChatMessage[] older =
        [
            new(ChatRole.User, $"oldest {_tag} {new string('x', 600)}"), new(ChatRole.Assistant, "a"),
            new(ChatRole.User, $"recent {_tag}"), new(ChatRole.Assistant, "b"),
        ];
        JsonElement stored = JsonSerializer.SerializeToElement(older, AIJsonUtilities.DefaultOptions);
        factory.Model.CallsTool("list_wallets");
        factory.Model.CallsTool("list_wallets");
        List<SseItem<string>> held = await HoldThinkingAsync(me, new { message = "Create a wallet", messages = stored }, factory.Model);
        JsonElement[] history = [.. stored.EnumerateArray(), .. Data(held, "history").GetProperty("messages").EnumerateArray()];

        List<ChatMessage> sent = await DecideAsync(me, held, decision, history, factory.Model);

        string prefix = SentBeforeHeldCall(sent);
        prefix.ShouldBe(SentWhenHeld(factory.Model));
        prefix.ShouldContain($"recent {_tag}");
        prefix.ShouldNotContain($"oldest {_tag}");
        HeldReasoning(sent).ShouldBe([$"held {_tag}"]);
    }

    /// <summary>
    /// #1388 — when the messages before the held call cannot be the same again (an image is not kept, the date
    /// line changed at midnight), its reasoning is left out: the provider would reject the request with it.
    /// </summary>
    /// <param name="case">What differs.</param>
    /// <param name="decision">Which button was pressed.</param>
    [Theory]
    [InlineData("image", "confirm")]
    [InlineData("image", "cancel")]
    [InlineData("midnight", "confirm")]
    public async Task Decide_WhenThePrefixChanged_LeavesReasoningOut(string @case, string decision)
    {
        var me = await _factory.HouseholdOwnerAsync();
        if (@case == "midnight")
            _factory.Clock.Advance(TimeSpan.FromMinutes(140));
        object? image = @case == "image" ? new { mediaType = "image/jpeg", data = Convert.ToBase64String([0xFF, 0xD8, 0xFF, 0xE0]) } : null;
        List<SseItem<string>> held = await HoldThinkingAsync(me, new { message = "Create a wallet", image });
        if (@case == "midnight")
            _factory.Clock.Advance(TimeSpan.FromMinutes(20));

        List<ChatMessage> sent = await DecideAsync(me, held, decision, Data(held, "history").GetProperty("messages"));

        SentBeforeHeldCall(sent).ShouldNotBe(SentWhenHeld());
        HeldReasoning(sent).ShouldBeEmpty();
        sent.SelectMany(m => m.Contents).OfType<FunctionCallContent>().Single().Name.ShouldBe("create_wallet");
    }

    /// <summary>#1388 — an attached file leaves the same note in both requests, so the reasoning still fits.</summary>
    [Fact]
    public async Task Confirm_WriteFromMessageWithFile_KeepsReasoning()
    {
        var me = await _factory.HouseholdOwnerAsync();
        List<SseItem<string>> held = await HoldThinkingAsync(
            me, new { message = "Create a wallet", document = new { name = "note.txt", text = "a wallet" } });

        List<ChatMessage> sent = await DecideAsync(me, held, "confirm", Data(held, "history").GetProperty("messages"));

        SentBeforeHeldCall(sent).ShouldBe(SentWhenHeld());
        HeldReasoning(sent).ShouldBe([$"held {_tag}"]);
    }

    /// <summary>#1388 — when the model fails after the confirmed write, the error says the change was saved, but only if it was.</summary>
    /// <param name="currency">The currency of the wallet; an unknown one makes the write fail.</param>
    /// <param name="timeout">Whether the provider times out instead of failing.</param>
    /// <param name="saved">Whether the write is saved.</param>
    [Theory]
    [InlineData("PLN", false, true)]
    [InlineData("PLN", true, true)]
    [InlineData("NOPE", false, false)]
    [InlineData("NOPE", true, false)]
    public async Task Confirm_ProviderFailsAfterTheWrite_SaysWhetherItWasSaved(string currency, bool timeout, bool saved)
    {
        var me = await _factory.HouseholdOwnerAsync();
        Dictionary<string, object?> wallet = Wallet($"Kept {_tag}");
        wallet["currency"] = currency;
        _factory.Model.CallsTool("create_wallet", wallet);
        List<SseItem<string>> held = await AssistantApiFactory.SendAsync(me, new { message = "Create a wallet" });
        if (timeout)
            _factory.Model.TimesOut();
        else
            _factory.Model.Fails();

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new
        {
            confirm = Data(held, "pending_action").GetProperty("token").GetString(),
            messages = Data(held, "history").GetProperty("messages"),
        });

        Data(events, "tool_result").GetProperty("ok").GetBoolean().ShouldBe(saved);
        Data(events, "error").GetProperty("message").GetString()!.Contains("change was saved", StringComparison.Ordinal).ShouldBe(saved);
        events[^1].EventType.ShouldBe("done");
        (await me.GetStringAsync("/api/investments/wallets", Ct)).Contains($"Kept {_tag}", StringComparison.Ordinal).ShouldBe(saved);
    }

    /// <summary>Cancel writes nothing and tells the model the user declined.</summary>
    [Fact]
    public async Task Cancel_HeldWrite_WritesNothingAndTellsModel()
    {
        var me = await _factory.HouseholdOwnerAsync();
        (string token, JsonElement history) = await HoldAsync(me, $"Cancelled {_tag}");
        _factory.Model.Answers("Okay, I left it.");

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { cancel = token, messages = history });

        events.Select(e => e.EventType).ShouldBe(["text", "history", "usage", "done"]);
        (await me.GetStringAsync("/api/investments/wallets", Ct)).ShouldNotContain($"Cancelled {_tag}");
        _factory.Model.Calls.Last().Messages.SelectMany(m => m.Contents).OfType<FunctionResultContent>().Last()
            .Result!.ToString()!.ShouldContain("cancelled");
    }

    /// <summary>A token that was altered, belongs to another user or has expired is refused with 400 and runs nothing.</summary>
    /// <param name="case">Which bad token to send.</param>
    [Theory]
    [InlineData("tampered")]
    [InlineData("other-user")]
    [InlineData("expired")]
    public async Task Confirm_BadToken_Returns400AndWritesNothing(string @case)
    {
        var me = await _factory.HouseholdOwnerAsync();
        (string token, JsonElement history) = await HoldAsync(me, $"Bad {_tag}");
        HttpClient caller = me;
        if (@case == "tampered")
            token = string.Concat(token.AsSpan(0, token.Length - 4), token.EndsWith("AAAA", StringComparison.Ordinal) ? "BBBB" : "AAAA");
        else if (@case == "other-user")
            caller = await _factory.HouseholdOwnerAsync();
        else
            _factory.Clock.Advance(TimeSpan.FromMinutes(31));

        var response = await caller.PostAsJsonAsync("/api/assistant/messages", new { confirm = token, messages = history }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        _factory.Model.Calls.Count.ShouldBe(1);
        (await me.GetStringAsync("/api/investments/wallets", Ct)).ShouldNotContain($"Bad {_tag}");
    }

    /// <summary>A field has one value: a write that names one twice, in any letter case, is turned back to the model.</summary>
    /// <param name="arguments">What the model sends.</param>
    [Theory]
    [InlineData("""{ "name": "A", "Name": "B" }""")]
    [InlineData("""{ "entries": [{ "amount": "1.00" }, { "amount": "1.00", "Amount": "2.00" }] }""")]
    [InlineData("""{ "entry": { "money": { "amount": "1.00", "amount": "2.00" } } }""")]
    public async Task SendMessage_WriteThatRepeatsAField_IsNotHeld(string arguments)
    {
        var me = await _factory.HouseholdOwnerAsync();
        using JsonDocument sent = JsonDocument.Parse(arguments);
        _factory.Model.CallsTool("create_wallet", sent.RootElement.EnumerateObject().ToDictionary(p => p.Name, p => (object?)p.Value.Clone()));
        _factory.Model.Answers("I will correct it.");

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Create a wallet" });

        events.Select(e => e.EventType).ShouldBe(["text", "history", "usage", "done"]);
        _factory.Model.Calls.Last().Messages.SelectMany(m => m.Contents).OfType<FunctionResultContent>().Single()
            .Result!.ToString()!.ShouldContain("more than once");
    }

    /// <summary>The card shows only what the tool reads: a write with a name that the tool does not have is turned back to the model.</summary>
    /// <param name="field">The name the model sends.</param>
    [Theory]
    [InlineData("Description")]
    [InlineData("comment")]
    public async Task SendMessage_WriteWithAFieldTheToolDoesNotHave_IsNotHeld(string field)
    {
        var me = await _factory.HouseholdOwnerAsync();
        _factory.Model.CallsTool("create_expense", new()
        {
            ["accountId"] = await AssistantApiFactory.CreateEnvelopeAsync(me),
            ["amount"] = "42.50",
            ["occurredOn"] = "2026-10-01",
            ["category"] = "Groceries",
            ["fundingSource"] = "HouseholdFunds",
            [field] = "Market",
        });
        _factory.Model.Answers("I will correct it.");

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Add an expense" });
        /*PROBE*/

        events.Select(e => e.EventType).ShouldBe(["text", "history", "usage", "done"]);
        string told = _factory.Model.Calls.Last().Messages.SelectMany(m => m.Contents).OfType<FunctionResultContent>().Single().Result!.ToString()!;
        told.ShouldContain($"does not have these fields: {field}");
        told.ShouldContain("description");
    }

    /// <summary>Only one action waits at a time: a second write in the same round is turned back to the model.</summary>
    [Fact]
    public async Task SendMessage_TwoWritesInOneRound_HoldsOnlyTheFirst()
    {
        var me = await _factory.HouseholdOwnerAsync();
        _factory.Model.CallsTools(("create_wallet", Wallet($"First {_tag}")), ("create_wallet", Wallet($"Second {_tag}")));

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Create two wallets" });

        events.Count(e => e.EventType == "pending_action").ShouldBe(1);
        Data(events, "pending_action").GetProperty("arguments").GetProperty("name").GetString().ShouldBe($"First {_tag}");
        Data(events, "history").GetProperty("messages").ToString().ShouldContain("Only one change can wait");
    }

    /// <summary>Tools annotated destructive are flagged so the card can warn.</summary>
    [Fact]
    public async Task SendMessage_DestructiveWrite_IsFlagged()
    {
        var me = await _factory.HouseholdOwnerAsync();
        _factory.Model.CallsTool("archive_wallet", new() { ["walletId"] = Guid.CreateVersion7() });

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Archive it" });

        Data(events, "pending_action").GetProperty("destructive").GetBoolean().ShouldBeTrue();
    }

    /// <summary>The ids of a held write are named from the tool results the model took them from; an unknown id stays unnamed.</summary>
    [Fact]
    public async Task SendMessage_WriteForSeveralWallets_SendsTheirNames()
    {
        var me = await _factory.HouseholdOwnerAsync();
        await AssistantApiFactory.CreateWalletAsync(me, $"Savings {_tag}");
        await AssistantApiFactory.CreateWalletAsync(me, $"Bonds {_tag}");
        var wallets = (await me.GetFromJsonAsync<JsonElement>("/api/investments/wallets", Ct)).GetProperty("items")
            .EnumerateArray().ToDictionary(w => w.GetProperty("name").GetString()!, w => w.GetProperty("id").GetString()!);
        string savings = wallets[$"Savings {_tag}"], bonds = wallets[$"Bonds {_tag}"], unknown = Guid.CreateVersion7().ToString();
        _factory.Model.CallsTool("list_wallets");
        _factory.Model.Answers("What are the balances?");
        List<SseItem<string>> listed = await AssistantApiFactory.SendAsync(me, new { message = "Record my balances" });

        _factory.Model.CallsTool("record_check_in", new()
        {
            ["asOf"] = "2026-10-28",
            ["entries"] = new[] { savings, bonds, unknown }.Select(id => new { walletId = id, amount = "100.00" }).ToArray(),
        });
        List<SseItem<string>> held = await AssistantApiFactory.SendAsync(
            me, new { message = "100 each", messages = Data(listed, "history").GetProperty("messages") });

        Data(held, "pending_action").GetProperty("names").Deserialize<Dictionary<string, string>>()
            .ShouldBe(new Dictionary<string, string> { [savings] = $"Savings {_tag}", [bonds] = $"Bonds {_tag}" }, ignoreOrder: true);
    }

    /// <summary>#1192 — the card for a deleted deposit gets its date, amount and direction from the server; the model is not told.</summary>
    [Fact]
    public async Task SendMessage_DeleteContribution_SendsWhatIsDeleted()
    {
        var me = await _factory.HouseholdOwnerAsync();
        (string wallet, string contribution) = await ContributionAsync(me);
        _factory.Model.CallsTool("delete_contribution", new() { ["walletId"] = wallet, ["contributionId"] = contribution });

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Delete that withdrawal" });

        JsonElement loss = Data(events, "pending_action").GetProperty("loss");
        loss.GetProperty("kind").GetString().ShouldBe("deleted");
        loss.GetProperty("values").Deserialize<Dictionary<string, string>>().ShouldBe(new Dictionary<string, string>
        {
            ["date"] = "2026-10-20",
            ["direction"] = "Withdrawal",
            ["amount"] = "250.00 PLN",
            ["note"] = $"Car {_tag}",
        }, ignoreOrder: true);
        Data(events, "history").ToString().ShouldNotContain($"Car {_tag}");
    }

    /// <summary>#1192 — values that cannot be read, missing or not the caller's to see, are reported as unreadable and nothing leaks.</summary>
    /// <param name="case">Why they cannot be read.</param>
    [Theory]
    [InlineData("missing")]
    [InlineData("other-user")]
    [InlineData("malformed")]
    public async Task SendMessage_DeleteContributionThatCannotBeRead_SaysSo(string @case)
    {
        var me = await _factory.HouseholdOwnerAsync();
        (string wallet, string contribution) = await ContributionAsync(me);
        HttpClient caller = @case == "other-user" ? await _factory.HouseholdOwnerAsync() : me;
        _factory.Model.CallsTool("delete_contribution", new()
        {
            ["walletId"] = wallet,
            ["contributionId"] = @case switch { "missing" => Guid.CreateVersion7().ToString(), "malformed" => "the last one", _ => contribution },
        });

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(caller, new { message = "Delete it" });

        JsonElement loss = Data(events, "pending_action").GetProperty("loss");
        loss.GetProperty("kind").GetString().ShouldBe("unreadable");
        loss.GetProperty("values").EnumerateObject().ShouldBeEmpty();
        string.Concat(events.Select(e => e.Data)).ShouldNotContain($"Car {_tag}");
    }

    /// <summary>#1300 — a corrected withdrawal shows what it replaces and is saved only after Confirm.</summary>
    [Fact]
    public async Task UpdateContribution_IsHeldWithTheOldValuesAndSavedOnConfirm()
    {
        var me = await _factory.HouseholdOwnerAsync();
        (string wallet, string contribution) = await ContributionAsync(me);
        string url = $"/api/investments/wallets/{wallet}/contributions";
        async Task<JsonElement> StoredAsync() => (await me.GetFromJsonAsync<JsonElement>(url, Ct)).GetProperty("items")
            .EnumerateArray().Single(item => item.GetProperty("id").GetString() == contribution);
        _factory.Model.CallsTool("update_contribution", new()
        {
            ["walletId"] = wallet,
            ["contributionId"] = contribution,
            ["date"] = "2026-10-20",
            ["direction"] = "Withdrawal",
            ["amount"] = "205.00",
            ["version"] = (await StoredAsync()).GetProperty("version").GetUInt32(),
        });

        List<SseItem<string>> held = await AssistantApiFactory.SendAsync(me, new { message = "It was 205" });

        JsonElement action = Data(held, "pending_action");
        action.GetProperty("loss").GetProperty("kind").GetString().ShouldBe("replaced");
        action.GetProperty("loss").GetProperty("values").ToString().ShouldBe("""{"amount":"250.00 PLN"}""");
        (await StoredAsync()).GetProperty("amount").GetString().ShouldBe("250.00");

        await ConfirmAsync(me, held);
        (await StoredAsync()).GetProperty("amount").GetString().ShouldBe("205.00");
    }

    /// <summary>#1300 — an empty wallet is described on a destructive card and deleted only after Confirm.</summary>
    [Fact]
    public async Task DeleteWallet_IsHeldWithTheWalletAndDeletedOnConfirm()
    {
        var me = await _factory.HouseholdOwnerAsync();
        await AssistantApiFactory.CreateWalletAsync(me, $"Mistake {_tag}");
        async Task<JsonElement[]> WalletsAsync()
            => [.. (await me.GetFromJsonAsync<JsonElement>("/api/investments/wallets", Ct)).GetProperty("items").EnumerateArray()];
        string wallet = (await WalletsAsync()).Single().GetProperty("id").GetString()!;
        _factory.Model.CallsTool("delete_wallet", new() { ["walletId"] = wallet });

        List<SseItem<string>> held = await AssistantApiFactory.SendAsync(me, new { message = "Delete it" });

        JsonElement action = Data(held, "pending_action");
        action.GetProperty("destructive").GetBoolean().ShouldBeTrue();
        action.GetProperty("loss").GetProperty("kind").GetString().ShouldBe("deleted");
        action.GetProperty("loss").GetProperty("values").GetProperty("name").GetString().ShouldBe($"Mistake {_tag}");
        (await WalletsAsync()).Length.ShouldBe(1);

        await ConfirmAsync(me, held);
        (await WalletsAsync()).ShouldBeEmpty();
    }

    /// <summary>#1366 — the card gets what a correction clears and what it replaces, and only the part that is not empty.</summary>
    /// <param name="amount">The amount the correction sends.</param>
    /// <param name="description">The description the correction sends.</param>
    /// <param name="expected">The loss on the card.</param>
    [Theory]
    [InlineData("43.00", null, """{"kind":"cleared","values":{"description":"Market"},"also":{"kind":"replaced","values":{"amount":"42.50"}}}""")]
    [InlineData("43.00", "Market", """{"kind":"replaced","values":{"amount":"42.50"}}""")]
    [InlineData("42.50", null, """{"kind":"cleared","values":{"description":"Market"}}""")]
    [InlineData("42.50", "Market", "null")]
    public async Task UpdateExpense_SendsWhatIsClearedAndReplaced(string amount, string? description, string expected)
    {
        var me = await _factory.HouseholdOwnerAsync();
        Guid account = await AssistantApiFactory.CreateEnvelopeAsync(me);
        HttpResponseMessage recorded = await me.PostAsJsonAsync("/api/budget/expenses", new
        {
            clientRequestId = Guid.CreateVersion7(),
            accountId = account,
            amount = "42.50",
            occurredOn = "2026-10-01",
            category = "Groceries",
            fundingSource = "HouseholdFunds",
            description = "Market",
        }, Ct);
        recorded.EnsureSuccessStatusCode();
        _factory.Model.CallsTool("update_expense", new()
        {
            ["expenseId"] = (await recorded.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("expenseId").GetString(),
            ["expectedRevision"] = 1,
            ["reason"] = "typo",
            ["amount"] = amount,
            ["occurredOn"] = "2026-10-01",
            ["category"] = "Groceries",
            ["fundingSource"] = "HouseholdFunds",
            ["description"] = description,
        });

        List<SseItem<string>> held = await AssistantApiFactory.SendAsync(me, new { message = "Correct it" });

        JsonSerializer.Serialize(Data(held, "pending_action").GetProperty("loss")).ShouldBe(expected);
    }

    private async Task ConfirmAsync(HttpClient me, List<SseItem<string>> held)
    {
        _factory.Model.Answers("Done.");
        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(
            me, new { confirm = Data(held, "pending_action").GetProperty("token").GetString(), messages = Data(held, "history").GetProperty("messages") });
        Data(events, "tool_result").GetProperty("ok").GetBoolean().ShouldBeTrue();
    }

    /// <summary>#1225 — a balance that a new one overwrites is on the card; recording the same one again is not.</summary>
    [Fact]
    public async Task SendMessage_RecordSnapshotOverASavedBalance_SendsTheOldOne()
    {
        var me = await _factory.HouseholdOwnerAsync();
        (string wallet, _) = await ContributionAsync(me);
        (await me.PutAsJsonAsync($"/api/investments/wallets/{wallet}/snapshots/2026-10-20", new { amount = "100.00" }, Ct)).EnsureSuccessStatusCode();
        _factory.Model.CallsTool("record_snapshot", new() { ["walletId"] = wallet, ["asOf"] = "2026-10-20", ["amount"] = "120.00" });
        List<SseItem<string>> changed = await AssistantApiFactory.SendAsync(me, new { message = "It was 120" });
        _factory.Model.CallsTool("record_snapshot", new() { ["walletId"] = wallet, ["asOf"] = "2026-10-20", ["amount"] = "100.00" });
        List<SseItem<string>> same = await AssistantApiFactory.SendAsync(me, new { message = "It was 100" });

        JsonElement loss = Data(changed, "pending_action").GetProperty("loss");
        loss.GetProperty("kind").GetString().ShouldBe("replaced");
        loss.GetProperty("values").ToString().ShouldBe("""{"amount":"100.00 PLN"}""");
        Data(same, "pending_action").GetProperty("loss").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    /// <summary>#1225 — the card for a voided expense describes it, and says so when the caller may not see it.</summary>
    [Fact]
    public async Task SendMessage_VoidExpense_SendsTheExpense()
    {
        var me = await _factory.HouseholdOwnerAsync();
        Guid envelope = await AssistantApiFactory.CreateEnvelopeAsync(me);
        HttpResponseMessage created = await me.PostAsJsonAsync("/api/budget/expenses", new
        {
            clientRequestId = Guid.CreateVersion7(),
            accountId = envelope,
            amount = "42.50",
            occurredOn = "2026-10-20",
            category = "Groceries",
            fundingSource = "HouseholdFunds",
            description = $"Market {_tag}",
        }, Ct);
        created.EnsureSuccessStatusCode();
        Guid expense = (await created.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("expenseId").GetGuid();
        Dictionary<string, object?> arguments = new() { ["expenseId"] = expense, ["operationKey"] = Guid.CreateVersion7(), ["expectedRevision"] = 1, ["reason"] = "twice" };
        _factory.Model.CallsTool("void_expense", arguments);
        List<SseItem<string>> mine = await AssistantApiFactory.SendAsync(me, new { message = "Void it" });
        HttpClient stranger = await _factory.HouseholdOwnerAsync();
        _factory.Model.CallsTool("void_expense", arguments);
        List<SseItem<string>> theirs = await AssistantApiFactory.SendAsync(stranger, new { message = "Void it" });

        JsonElement loss = Data(mine, "pending_action").GetProperty("loss");
        loss.GetProperty("kind").GetString().ShouldBe("voided");
        loss.GetProperty("values").GetProperty("description").GetString().ShouldBe($"Market {_tag}");
        Data(theirs, "pending_action").GetProperty("loss").GetProperty("kind").GetString().ShouldBe("unreadable");
        string.Concat(theirs.Select(e => e.Data)).ShouldNotContain($"Market {_tag}");
    }

    /// <summary>#1192 — a write that removes nothing sends no loss, so its card stays as it was.</summary>
    [Fact]
    public async Task SendMessage_WriteThatRemovesNothing_SendsNoLoss()
    {
        var me = await _factory.HouseholdOwnerAsync();
        _factory.Model.CallsTool("create_wallet", Wallet($"Plain {_tag}"));

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Create a wallet" });

        Data(events, "pending_action").GetProperty("loss").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    /// <summary>A request must carry exactly one of message, confirm and cancel.</summary>
    [Fact]
    public async Task SendMessage_MessageAndConfirm_Returns400()
    {
        var me = await _factory.HouseholdOwnerAsync();

        var response = await me.PostAsJsonAsync("/api/assistant/messages", new { message = "Hi", confirm = "x" }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    /// <inheritdoc />
    public void Dispose() => _factory.Dispose();

    private async Task<(string Token, JsonElement History)> HoldAsync(HttpClient me, string name)
    {
        _factory.Model.CallsTool("create_wallet", Wallet(name));
        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Create a wallet" });
        return (Data(events, "pending_action").GetProperty("token").GetString()!, Data(events, "history").GetProperty("messages"));
    }

    private async Task<(string Wallet, string Contribution)> ContributionAsync(HttpClient me)
    {
        await AssistantApiFactory.CreateWalletAsync(me, $"Broker {_tag}");
        string wallet = (await me.GetFromJsonAsync<JsonElement>("/api/investments/wallets", Ct)).GetProperty("items")
            .EnumerateArray().Single().GetProperty("id").GetString()!;
        HttpResponseMessage recorded = await me.PostAsJsonAsync($"/api/investments/wallets/{wallet}/contributions",
            new { clientRequestId = Guid.CreateVersion7(), date = "2026-10-20", direction = "Withdrawal", amount = "250.00", note = $"Car {_tag}" }, Ct);
        recorded.EnsureSuccessStatusCode();
        // A newer one, so a read that ignores the id is noticed.
        (await me.PostAsJsonAsync($"/api/investments/wallets/{wallet}/contributions",
            new { clientRequestId = Guid.CreateVersion7(), date = "2026-10-21", direction = "Deposit", amount = "10.00", note = $"Other {_tag}" }, Ct)).EnsureSuccessStatusCode();
        return (wallet, (await recorded.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("id").GetString()!);
    }

    // The model thinks and proposes a wallet as its last answer in the turn; reads queued before run first.
    private async Task<List<SseItem<string>>> HoldThinkingAsync(HttpClient me, object request, ScriptedChatClient? model = null)
    {
        (model ?? _factory.Model).ThinksThenCallsTool($"held {_tag}", "create_wallet", Wallet($"Held {_tag}"));
        return await AssistantApiFactory.SendAsync(me, request);
    }

    // Presses the button and returns what the model was sent.
    private async Task<List<ChatMessage>> DecideAsync(
        HttpClient me, List<SseItem<string>> held, string decision, object history, ScriptedChatClient? model = null)
    {
        await AssistantApiFactory.SendAsync(me, new Dictionary<string, object?>
        {
            [decision] = Data(held, "pending_action").GetProperty("token").GetString(),
            ["messages"] = history,
        });
        return [.. (model ?? _factory.Model).Calls.Last().Messages];
    }

    // The second last call: the last one is the answer to the decision.
    private string SentWhenHeld(ScriptedChatClient? model = null) => Wire((model ?? _factory.Model).Calls.SkipLast(1).Last().Messages);

    private static string SentBeforeHeldCall(List<ChatMessage> sent)
        => Wire(sent.TakeWhile(m => !m.Contents.OfType<FunctionCallContent>().Any(c => c.Name == "create_wallet")));

    private static List<string> HeldReasoning(List<ChatMessage> sent)
        => [.. sent.SelectMany(m => m.Contents).OfType<TextReasoningContent>().Select(r => r.Text)];

    // Results keep their .NET type here: the provider client encodes a string and a JSON string differently.
    private static string Wire(IEnumerable<ChatMessage> messages)
        => string.Join('\n', messages.SelectMany(m => m.Contents.Select(c => c switch
        {
            TextReasoningContent => null,
            FunctionResultContent r => $"{m.Role} result {r.CallId} {r.Result?.GetType().Name} {r.Result}",
            FunctionCallContent f => $"{m.Role} call {f.CallId} {f.Name} {JsonSerializer.Serialize(f.Arguments)}",
            DataContent d => $"{m.Role} data {d.Uri}",
            _ => $"{m.Role} text {c}",
        })).Where(line => line is not null));

    // What Anthropic compares before a thinking block: not the cache marks, and not earlier thinking.
    private static string Compared(JsonNode node)
    {
        JsonNode copy = node.DeepClone();
        JsonArray blocks = copy as JsonArray ?? copy["content"]!.AsArray();
        blocks.RemoveAll(block => block?["type"]?.GetValue<string>() == "thinking");
        foreach (JsonObject block in blocks.OfType<JsonObject>())
            block.Remove("cache_control");

        return copy.ToJsonString();
    }

    private static string HeldCallId(JsonElement history)
        => history.Deserialize<List<ChatMessage>>(AIJsonUtilities.DefaultOptions)!
            .SelectMany(m => m.Contents).OfType<FunctionCallContent>().Single().CallId;

    private static Dictionary<string, object?> Wallet(string name)
        => new() { ["name"] = name, ["institution"] = "XTB", ["kind"] = "Brokerage", ["currency"] = "PLN", ["visibility"] = "Private" };

    private static JsonElement Data(List<SseItem<string>> events, string type)
        => JsonDocument.Parse(events.First(e => e.EventType == type).Data).RootElement;
}
