namespace Assistant.IntegrationTests.Api;

using System.Net;
using System.Net.Http.Json;
using System.Net.ServerSentEvents;
using System.Text.Json;
using Assistant.IntegrationTests.Infrastructure;
using Microsoft.Extensions.AI;

/// <summary>#646 — per-user daily token budget, request rate and history allowance. The scripted model reports 110 tokens per call.</summary>
public sealed class AssistantLimitsTests(AssistantDatabaseFixture databases) : IClassFixture<AssistantDatabaseFixture>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Once today's budget is used, the next request is a 429 and the model is not called; other users are unaffected.</summary>
    [Fact]
    public async Task SendMessage_OverDailyBudget_Returns429WithoutCallingModel()
    {
        using var factory = Factory(("Assistant:DailyTokenBudget", "100"));
        var me = await factory.HouseholdOwnerAsync();
        var other = await factory.HouseholdOwnerAsync();
        await AssistantApiFactory.SendAsync(me, new { message = "First" });

        var refused = await PostAsync(me, "Second");

        await ShouldRefuseAsync(refused, "daily_budget");
        factory.Model.Calls.Count.ShouldBe(1);
        (await PostAsync(other, "Mine is fresh")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>The budget is per server day: after midnight the same user is served again.</summary>
    [Fact]
    public async Task SendMessage_NextServerDay_ResetsBudget()
    {
        using var factory = Factory(("Assistant:DailyTokenBudget", "100"));
        var me = await factory.HouseholdOwnerAsync();
        await AssistantApiFactory.SendAsync(me, new { message = "First" });
        (await PostAsync(me, "Second")).StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);

        factory.Clock.Advance(TimeSpan.FromHours(3)); // 21:30 → 00:30 next day

        (await PostAsync(me, "Third")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>The budget is re-checked before every model call, so a turn stops mid-way instead of overrunning it.</summary>
    [Fact]
    public async Task SendMessage_BudgetUsedMidTurn_StopsBeforeNextModelCall()
    {
        using var factory = Factory(("Assistant:DailyTokenBudget", "100"));
        var me = await factory.HouseholdOwnerAsync();
        factory.Model.CallsTool("list_wallets");
        factory.Model.Answers("Never sent");

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Wallets?" });

        factory.Model.Calls.Count.ShouldBe(1);
        events.Select(e => e.EventType).ShouldBe(["tool_call", "tool_result", "error", "history", "usage", "done"]);
    }

    /// <summary>More requests than <c>RequestsPerMinute</c> are refused until the next minute.</summary>
    [Fact]
    public async Task SendMessage_OverRequestRate_Returns429UntilNextMinute()
    {
        using var factory = Factory(("Assistant:RequestsPerMinute", "2"));
        var me = await factory.HouseholdOwnerAsync();
        await AssistantApiFactory.SendAsync(me, new { message = "One" });
        await AssistantApiFactory.SendAsync(me, new { message = "Two" });

        var refused = await PostAsync(me, "Three");

        await ShouldRefuseAsync(refused, "request_rate");
        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        (await PostAsync(me, "Four")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    /// <summary>A decision can finish at the daily limit using only the held action and its history.</summary>
    /// <param name="confirm">Whether to run or decline the held action.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Decide_OverDailyBudget_FinishesWithoutCallingModel(bool confirm)
    {
        using var factory = Factory(("Assistant:DailyTokenBudget", "100"));
        var me = await factory.HouseholdOwnerAsync();
        Dictionary<string, object?> decision = await HoldWalletAsync(factory, me, confirm);

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, decision);

        events.Select(e => e.EventType).ShouldBe(confirm
            ? ["tool_call", "tool_result", "history", "usage", "done"]
            : ["history", "usage", "done"]);
        if (confirm)
            Data(events, "tool_result").GetProperty("ok").GetBoolean().ShouldBeTrue();
        Data(events, "history").ToString().ShouldContain(confirm ? "Limit test wallet" : "cancelled");
        Data(events, "usage").GetProperty("inputTokens").GetInt64().ShouldBe(0);
        Data(events, "usage").GetProperty("todayTokens").GetInt64().ShouldBe(110);
        factory.Model.Calls.Count.ShouldBe(1);
        string wallets = await me.GetStringAsync("/api/investments/wallets", Ct);
        wallets.Contains("Limit test wallet", StringComparison.Ordinal).ShouldBe(confirm);
    }

    /// <summary>The minute limit still refuses either decision, including when both limits are exhausted.</summary>
    /// <param name="confirm">Whether to run or decline the held action.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Decide_OverRequestRate_Returns429AndCanRetry(bool confirm)
    {
        using var factory = Factory(("Assistant:DailyTokenBudget", "100"), ("Assistant:RequestsPerMinute", "1"));
        var me = await factory.HouseholdOwnerAsync();
        Dictionary<string, object?> decision = await HoldWalletAsync(factory, me, confirm);

        using var refused = await me.PostAsJsonAsync("/api/assistant/messages", decision, Ct);

        await ShouldRefuseAsync(refused, "request_rate");
        (await me.GetStringAsync("/api/investments/wallets", Ct)).ShouldNotContain("Limit test wallet");
        factory.Model.Calls.Count.ShouldBe(1);

        factory.Clock.Advance(TimeSpan.FromMinutes(1));
        await AssistantApiFactory.SendAsync(me, decision);
        using var refusedAgain = await me.PostAsJsonAsync("/api/assistant/messages", decision, Ct);
        await ShouldRefuseAsync(refusedAgain, "request_rate");
        factory.Model.Calls.Count.ShouldBe(1);
    }

    /// <summary>Cache reads count at one tenth, rounded up. Other inputs and outputs count in full.</summary>
    [Fact]
    public async Task SendMessage_CachedInput_DiscountsOnlyCacheReads()
    {
        using var factory = Factory(("Assistant:DailyTokenBudget", "100"));
        var me = await factory.HouseholdOwnerAsync();
        factory.Model.Answers("First", new UsageDetails { InputTokenCount = 100, CachedInputTokenCount = 73, OutputTokenCount = 10 });

        JsonElement usage = Data(await AssistantApiFactory.SendAsync(me, new { message = "First" }), "usage");

        usage.GetProperty("inputTokens").GetInt64().ShouldBe(100);
        usage.GetProperty("todayTokens").GetInt64().ShouldBe(45);
        (await PostAsync(me, "Second")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await PostAsync(me, "Third")).StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        factory.Model.Calls.Count.ShouldBe(2);
    }

    /// <summary>The usage event reports the request's tokens and today's running total against the budget.</summary>
    [Fact]
    public async Task SendMessage_SecondRequest_ReportsTodaysTotalAndBudget()
    {
        using var factory = Factory(("Assistant:DailyTokenBudget", "5000"));
        var me = await factory.HouseholdOwnerAsync();
        await AssistantApiFactory.SendAsync(me, new { message = "One" });

        JsonElement usage = Data(await AssistantApiFactory.SendAsync(me, new { message = "Two" }), "usage");

        usage.GetProperty("inputTokens").GetInt64().ShouldBe(100);
        usage.GetProperty("outputTokens").GetInt64().ShouldBe(10);
        usage.GetProperty("todayTokens").GetInt64().ShouldBe(220);
        usage.GetProperty("dailyBudget").GetInt64().ShouldBe(5000);
    }

    /// <summary>History beyond the allowance is dropped oldest-first, whole turns at a time.</summary>
    [Fact]
    public async Task SendMessage_HistoryOverAllowance_SendsOnlyRecentTurns()
    {
        using var factory = Factory(("Assistant:MaxHistoryTokens", "100"));
        var me = await factory.HouseholdOwnerAsync();
        var history = JsonSerializer.SerializeToElement(
            new List<ChatMessage>
            {
                new(ChatRole.User, new string('x', 2000)),
                new(ChatRole.Assistant, "Old answer"),
                new(ChatRole.User, "Recent question"),
                new(ChatRole.Assistant, "Recent answer"),
            },
            AIJsonUtilities.DefaultOptions);

        await AssistantApiFactory.SendAsync(me, new { message = "Now", messages = history });

        factory.Model.Calls.Single().Messages.Where(m => m.Role != ChatRole.System).Select(m => m.Text)
            .ShouldBe(["Recent question", "Recent answer", "Now"]);
    }

    /// <summary>A call that fails after streaming is still charged, so failing every request cannot dodge the daily budget.</summary>
    [Fact]
    public async Task SendMessage_ProviderFailsMidStream_StillCountsTokens()
    {
        using var factory = Factory(("Assistant:DailyTokenBudget", "100"));
        var me = await factory.HouseholdOwnerAsync();
        factory.Model.FailsAfterStreaming("Partial");

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "First" });
        var next = await PostAsync(me, "Second");

        events.Select(e => e.EventType).ShouldBe(["text", "error", "done"]);
        next.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        factory.Model.Calls.Count.ShouldBe(1);
    }

    /// <summary>A result over the allowance reaches the model as a note, and the turn goes on.</summary>
    [Fact]
    public async Task SendMessage_ToolResultOverAllowance_SendsNoteInstead()
    {
        using var factory = Factory(("Assistant:MaxToolResultTokens", "100"));
        factory.ExtraTools.Add(LargeResultTool.Create());
        var me = await factory.HouseholdOwnerAsync();
        factory.Model.CallsTool(LargeResultTool.Name, LargeResult('a', 401));
        factory.Model.Answers("Which month?");

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Everything" });

        string result = ToolResults(factory).Single();
        result.ShouldNotContain("aaa");
        result.ShouldContain("too large");
        events.Select(e => e.EventType).ShouldBe(["tool_call", "tool_result", "text", "history", "usage", "done"]);
        Data(events, "tool_result").GetProperty("ok").GetBoolean().ShouldBeTrue();
    }

    /// <summary>The results of one request share the allowance: the first fits, the second no longer does.</summary>
    [Fact]
    public async Task SendMessage_ToolResultsTogetherOverAllowance_KeepsOnlyWhatFits()
    {
        using var factory = Factory(("Assistant:MaxToolResultTokens", "100"));
        factory.ExtraTools.Add(LargeResultTool.Create());
        var me = await factory.HouseholdOwnerAsync();
        factory.Model.CallsTool(LargeResultTool.Name, LargeResult('a', 240));
        factory.Model.CallsTool(LargeResultTool.Name, LargeResult('b', 240));

        await AssistantApiFactory.SendAsync(me, new { message = "Both" });

        List<string> results = ToolResults(factory);
        results.Count.ShouldBe(2);
        results[0].ShouldContain(new string('a', 240));
        results[1].ShouldNotContain("bbb");
        results[1].ShouldContain("used up");
        results[1].ShouldNotContain("too large");
    }

    /// <summary>A result that could never fit is called too large, also when earlier results took part of the allowance.</summary>
    [Fact]
    public async Task SendMessage_ToolResultOverWholeAllowanceAfterAnother_SaysTooLarge()
    {
        using var factory = Factory(("Assistant:MaxToolResultTokens", "100"));
        factory.ExtraTools.Add(LargeResultTool.Create());
        var me = await factory.HouseholdOwnerAsync();
        factory.Model.CallsTool(LargeResultTool.Name, LargeResult('a', 240));
        factory.Model.CallsTool(LargeResultTool.Name, LargeResult('b', 401));

        await AssistantApiFactory.SendAsync(me, new { message = "Both" });

        ToolResults(factory)[1].ShouldContain("too large");
    }

    /// <summary>A tool error reaches the model whatever its length, so it can react to it.</summary>
    [Fact]
    public async Task SendMessage_ToolErrorOverAllowance_IsPassedOn()
    {
        using var factory = Factory(("Assistant:MaxToolResultTokens", "1"));
        factory.ExtraTools.Add(LargeResultTool.Create());
        var me = await factory.HouseholdOwnerAsync();
        factory.Model.CallsTool(LargeResultTool.Name, LargeResult('a', -1));

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, new { message = "Fail" });

        Data(events, "tool_result").GetProperty("ok").GetBoolean().ShouldBeFalse();
        string result = ToolResults(factory).Single();
        result.Length.ShouldBeGreaterThan(4);
        result.ShouldNotContain("ran successfully");
    }

    /// <summary>A result that was left out is logged by tool and size, so a default that is too low shows up.</summary>
    [Fact]
    public async Task SendMessage_ToolResultLeftOut_IsLoggedWithoutItsContent()
    {
        using var factory = Factory(("Assistant:MaxToolResultTokens", "100"));
        factory.ExtraTools.Add(LargeResultTool.Create());
        var me = await factory.HouseholdOwnerAsync();
        factory.Model.CallsTool(LargeResultTool.Name, LargeResult('a', 401));

        await AssistantApiFactory.SendAsync(me, new { message = "Everything" });

        List<string> log = [.. factory.Services.GetFakeLogCollector().GetSnapshot().Select(r => r.Message)];
        log.ShouldContain("Assistant left out the result of tool large_result_tool: 401 characters, 400 left");
        log.ShouldNotContain(m => m.Contains("aaaa"));
    }

    /// <summary>A confirmed change whose result does not fit is still reported to the model as made.</summary>
    [Fact]
    public async Task Decide_ResultOverAllowance_TellsModelTheChangeWasMade()
    {
        using var factory = Factory(("Assistant:MaxToolResultTokens", "1"));
        var me = await factory.HouseholdOwnerAsync();
        Dictionary<string, object?> decision = await HoldWalletAsync(factory, me, confirm: true);

        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(me, decision);

        Data(events, "tool_result").GetProperty("ok").GetBoolean().ShouldBeTrue();
        ToolResults(factory).Single().ShouldContain("ran successfully");
        (await me.GetStringAsync("/api/investments/wallets", Ct)).ShouldContain("Limit test wallet");
    }

    /// <summary>An allowance of zero would hide every result, so the host refuses to start with it.</summary>
    [Fact]
    public void Startup_ToolResultAllowanceNotPositive_Throws()
    {
        using var factory = Factory(("Assistant:MaxToolResultTokens", "0"));

        Should.Throw<InvalidOperationException>(() => factory.CreateClient()).Message.ShouldContain("MaxToolResultTokens");
    }

    /// <summary>The log line of a turn says how much of the input came from the prompt cache, summed over its model calls.</summary>
    [Fact]
    public async Task SendMessage_CachedInput_IsLoggedForTheTurn()
    {
        using var factory = Factory();
        var me = await factory.HouseholdOwnerAsync();
        factory.Model.CallsTool("list_wallets", usage: new UsageDetails { InputTokenCount = 100, CachedInputTokenCount = 40, OutputTokenCount = 10 });
        factory.Model.Answers("None", new UsageDetails { InputTokenCount = 200, CachedInputTokenCount = 73, OutputTokenCount = 10 });

        await AssistantApiFactory.SendAsync(me, new { message = "Wallets?" });

        factory.Services.GetFakeLogCollector().GetSnapshot().Select(r => r.Message)
            .ShouldContain("Assistant turn used 300 input (113 cached) and 20 output tokens");
    }

    private static Dictionary<string, object?> LargeResult(char letter, int length) => new() { ["letter"] = letter, ["length"] = length };

    // What the model was given in its last call.
    private static List<string> ToolResults(AssistantApiFactory factory)
        => [.. factory.Model.Calls.Last().Messages.SelectMany(m => m.Contents).OfType<FunctionResultContent>().Select(r => $"{r.Result}")];

    private static async Task<Dictionary<string, object?>> HoldWalletAsync(AssistantApiFactory factory, HttpClient client, bool confirm)
    {
        factory.Model.CallsTool("create_wallet", new Dictionary<string, object?>
        {
            ["name"] = "Limit test wallet",
            ["currency"] = "PLN",
            ["visibility"] = "Private",
            ["institution"] = "XTB",
            ["kind"] = "Brokerage",
        });
        List<SseItem<string>> events = await AssistantApiFactory.SendAsync(client, new { message = "Create a wallet" });
        return new()
        {
            [confirm ? "confirm" : "cancel"] = Data(events, "pending_action").GetProperty("token").GetString(),
            ["messages"] = Data(events, "history").GetProperty("messages"),
        };
    }

    private static async Task ShouldRefuseAsync(HttpResponseMessage response, string reason)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        JsonElement problem = await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
        problem.GetProperty("reason").GetString().ShouldBe(reason);
    }

    private AssistantApiFactory Factory(params (string Key, string? Value)[] settings)
        => new(databases, settings.ToDictionary(s => s.Key, s => s.Value));

    private static Task<HttpResponseMessage> PostAsync(HttpClient client, string message)
        => client.PostAsJsonAsync("/api/assistant/messages", new { message }, Ct);

    private static JsonElement Data(List<SseItem<string>> events, string type)
        => JsonDocument.Parse(events.First(e => e.EventType == type).Data).RootElement;
}
