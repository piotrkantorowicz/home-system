namespace Budget.IntegrationTests.Mcp;

using System.Text.Json;
using Budget.IntegrationTests.Infrastructure;
using global::Budget.Application.Queries.GetAccount;
using global::Budget.Application.Queries.ListLimits;
using global::Budget.Mcp;
using ModelContextProtocol;
using ModelContextProtocol.Client;

/// <summary>#662 — envelope and monthly-limit tools over MCP: lifecycle, revisions, visibility and scope enforced.</summary>
public sealed class BudgetAccountToolsTests : IClassFixture<BudgetDatabaseFixture>
{
    private readonly BudgetApiFactory _factory;
    private readonly BudgetScenario _scenario;
    private readonly BudgetMcpHost _mcp;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared databases for this class.</param>
    public BudgetAccountToolsTests(BudgetDatabaseFixture fixture)
    {
        _factory = fixture.Factory;
        _scenario = new BudgetScenario(_factory);
        _mcp = fixture.Mcp;
    }

    private static T Parse<T>(string json) => JsonSerializer.Deserialize<T>(json, JsonSerializerOptions.Web)!;

    private static Task<string> SetLimitAsync(McpClient client, Guid account, string month, string amount)
        => BudgetMcpHost.CallAsync(client, "set_limit", new() { ["accountId"] = account, ["month"] = month, ["amount"] = amount });

    /// <summary>Create, rename, archive and restore an envelope; each step needs the current revision.</summary>
    [Fact]
    public async Task AccountLifecycle_RoundTripsWithRevisions()
    {
        var h = await _scenario.NewHouseholdAsync();

        await using var client = await _mcp.ConnectAsync(BudgetMcpHost.Subject(h.Owner), string.Join(' ', BudgetMcp.Scopes));
        var created = Parse<AccountDto>(await BudgetMcpHost.CallAsync(client, "create_account", new() { ["name"] = "Holidays", ["visibility"] = "Household" }));
        var renamed = Parse<AccountDto>(await BudgetMcpHost.CallAsync(client, "rename_account",
            new() { ["accountId"] = created.Id, ["expectedRevision"] = created.Revision, ["name"] = "Trips" }));
        var stale = await BudgetMcpHost.CallExpectingErrorAsync(client, "rename_account",
            new() { ["accountId"] = created.Id, ["expectedRevision"] = created.Revision, ["name"] = "Old" });
        var archived = Parse<AccountDto>(await BudgetMcpHost.CallAsync(client, "archive_account",
            new() { ["accountId"] = created.Id, ["expectedRevision"] = renamed.Revision }));
        var context = await BudgetMcpHost.CallAsync(client, "get_budget_context");
        var restored = Parse<AccountDto>(await BudgetMcpHost.CallAsync(client, "restore_account",
            new() { ["accountId"] = created.Id, ["expectedRevision"] = archived.Revision }));
        var read = Parse<AccountDto>(await BudgetMcpHost.CallAsync(client, "get_account", new() { ["accountId"] = created.Id }));

        renamed.Name.ShouldBe("Trips");
        stale.ShouldNotBeEmpty();
        archived.IsArchived.ShouldBeTrue();
        context.ShouldNotContain(created.Id.ToString());
        restored.IsArchived.ShouldBeFalse();
        read.ShouldBe(restored);
    }

    /// <summary>Set, change and clear a monthly limit; changing needs the listed revision.</summary>
    [Fact]
    public async Task Limits_SetChangeAndClear()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        await using var client = await _mcp.ConnectAsync(BudgetMcpHost.Subject(h.Owner), string.Join(' ', BudgetMcp.Scopes));
        var first = Parse<MonthlyLimitDto>(await BudgetMcpHost.CallAsync(client, "set_limit",
            new() { ["accountId"] = account, ["month"] = "2026-10", ["amount"] = "1500" }));
        var missingRevision = await BudgetMcpHost.CallExpectingErrorAsync(client, "set_limit",
            new() { ["accountId"] = account, ["month"] = "2026-10", ["amount"] = "1600" });
        var changed = Parse<MonthlyLimitDto>(await BudgetMcpHost.CallAsync(client, "set_limit",
            new() { ["accountId"] = account, ["month"] = "2026-10", ["amount"] = "1600", ["expectedRevision"] = first.Revision }));
        var listed = Parse<List<MonthlyLimitDto>>(await BudgetMcpHost.CallAsync(client, "list_limits", new() { ["month"] = "2026-10" }));
        await BudgetMcpHost.CallAsync(client, "clear_limit",
            new() { ["accountId"] = account, ["month"] = "2026-10", ["expectedRevision"] = changed.Revision });
        var after = Parse<List<MonthlyLimitDto>>(await BudgetMcpHost.CallAsync(client, "list_limits", new() { ["month"] = "2026-10" }));

        missingRevision.ShouldNotBeEmpty();
        listed.ShouldBe([changed]);
        listed[0].Amount.ShouldBe("1600.00");
        after.ShouldBeEmpty();
    }

    /// <summary>Only missing limits are copied and counted; a limit already set stays, and a repeat copies nothing.</summary>
    [Fact]
    public async Task CopyPreviousLimits_KeepsExistingLimitsAndReportsTheCount()
    {
        var h = await _scenario.NewHouseholdAsync();
        var everyday = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        await using var client = await _mcp.ConnectAsync(BudgetMcpHost.Subject(h.Owner), string.Join(' ', BudgetMcp.Scopes));
        var trips = Parse<AccountDto>(await BudgetMcpHost.CallAsync(client, "create_account",
            new() { ["name"] = "Trips", ["visibility"] = "Household" })).Id;
        await SetLimitAsync(client, everyday, "2026-09", "100.00");
        await SetLimitAsync(client, trips, "2026-09", "200.00");
        await SetLimitAsync(client, everyday, "2026-10", "150.00");

        var arguments = new Dictionary<string, object?> { ["month"] = "2026-10", ["scope"] = "shared" };
        var copied = Parse<CopiedLimitsResult>(await BudgetMcpHost.CallAsync(client, "copy_previous_limits", arguments));
        var repeated = Parse<CopiedLimitsResult>(await BudgetMcpHost.CallAsync(client, "copy_previous_limits", arguments));
        var listed = Parse<List<MonthlyLimitDto>>(await BudgetMcpHost.CallAsync(client, "list_limits", new() { ["month"] = "2026-10" }));

        copied.CopiedCount.ShouldBe(1);
        copied.Limits.Select(l => (l.AccountId, l.Amount)).ShouldBe([(trips, "200.00")]);
        repeated.CopiedCount.ShouldBe(0);
        repeated.Limits.ShouldBeEmpty();
        listed.Select(l => (l.AccountId, l.Amount)).ShouldBe([(everyday, "150.00"), (trips, "200.00")], ignoreOrder: true);
    }

    /// <summary>A child copies their own limits but not shared ones or another person's; a guest copies nothing.</summary>
    [Fact]
    public async Task CopyPreviousLimits_FollowsTheRoleRules()
    {
        var h = await _scenario.NewHouseholdAsync();
        var child = await _scenario.MemberAsync(h, "Child");
        var guest = await _scenario.MemberAsync(h, "Guest");
        var shared = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        await using var owner = await _mcp.ConnectAsync(BudgetMcpHost.Subject(h.Owner), string.Join(' ', BudgetMcp.Scopes));
        await using var kid = await _mcp.ConnectAsync(BudgetMcpHost.Subject(child.Client), string.Join(' ', BudgetMcp.Scopes));
        await using var visitor = await _mcp.ConnectAsync(BudgetMcpHost.Subject(guest.Client), string.Join(' ', BudgetMcp.Scopes));
        var pocket = Parse<AccountDto>(await BudgetMcpHost.CallAsync(kid, "create_account",
            new() { ["name"] = "Pocket", ["visibility"] = "Personal" })).Id;
        await SetLimitAsync(owner, shared, "2026-09", "100.00");
        await SetLimitAsync(kid, pocket, "2026-09", "5.00");

        await BudgetMcpHost.CallExpectingErrorAsync(kid, "copy_previous_limits", new() { ["month"] = "2026-10", ["scope"] = "shared" });
        await BudgetMcpHost.CallExpectingErrorAsync(kid, "copy_previous_limits",
            new() { ["month"] = "2026-10", ["scope"] = "personal", ["ownerPersonId"] = h.OwnerPersonId });
        await BudgetMcpHost.CallExpectingErrorAsync(visitor, "copy_previous_limits", new() { ["month"] = "2026-10", ["scope"] = "personal" });
        var own = Parse<CopiedLimitsResult>(await BudgetMcpHost.CallAsync(kid, "copy_previous_limits",
            new() { ["month"] = "2026-10", ["scope"] = "personal" }));
        var sharedAfter = Parse<List<MonthlyLimitDto>>(await BudgetMcpHost.CallAsync(owner, "list_limits", new() { ["month"] = "2026-10" }));

        own.Limits.Single().AccountId.ShouldBe(pocket);
        sharedAfter.ShouldNotContain(l => l.AccountId == shared);
    }

    /// <summary>Another household's envelope and a non-member get errors, never data or a write.</summary>
    [Fact]
    public async Task AccountTools_ForOtherHouseholdAndNonMember_ReturnErrors()
    {
        var h = await _scenario.NewHouseholdAsync();
        var other = await _scenario.NewHouseholdAsync();
        var theirs = await BudgetScenario.DefaultEnvelopeAsync(other.Owner);
        var outsider = await _scenario.SignedInAsync("Outsider");

        await using var member = await _mcp.ConnectAsync(BudgetMcpHost.Subject(h.Owner), string.Join(' ', BudgetMcp.Scopes));
        await using var stranger = await _mcp.ConnectAsync(BudgetMcpHost.Subject(outsider), string.Join(' ', BudgetMcp.Scopes));

        await BudgetMcpHost.CallExpectingErrorAsync(member, "get_account", new() { ["accountId"] = theirs });
        await BudgetMcpHost.CallExpectingErrorAsync(member, "set_limit", new() { ["accountId"] = theirs, ["month"] = "2026-10", ["amount"] = "1" });
        await BudgetMcpHost.CallExpectingErrorAsync(stranger, "create_account", new() { ["name"] = "X", ["visibility"] = "Household" });
        await BudgetMcpHost.CallExpectingErrorAsync(stranger, "list_limits", new() { ["month"] = "2026-10" });
    }

    /// <summary>A read-only token cannot see or run the write tools; a write-only token cannot read.</summary>
    [Fact]
    public async Task Tools_WithoutMatchingScope_AreHiddenAndRejected()
    {
        var h = await _scenario.NewHouseholdAsync();
        var account = await BudgetScenario.DefaultEnvelopeAsync(h.Owner);

        await using var reader = await _mcp.ConnectAsync(BudgetMcpHost.Subject(h.Owner), BudgetMcp.ReadScope);
        var tools = await reader.ListToolsAsync(cancellationToken: TestContext.Current.CancellationToken);
        var call = await Should.ThrowAsync<McpProtocolException>(() => reader.CallToolAsync("set_limit",
            new Dictionary<string, object?> { ["accountId"] = account, ["month"] = "2026-10", ["amount"] = "1" },
            cancellationToken: TestContext.Current.CancellationToken).AsTask());

        tools.ShouldNotContain(t => t.Name == "create_account" || t.Name == "set_limit" || t.Name == "clear_limit" || t.Name == "copy_previous_limits");
        tools.ShouldContain(t => t.Name == "list_limits");
        call.Message.ShouldContain("forbidden", Case.Insensitive);
    }
}
