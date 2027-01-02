namespace Budget.Mcp;

using System.Text.Json;
using Budget.Application.Common;
using Budget.Application.Queries.GetAccount;
using Budget.Application.Queries.GetExpense;
using Budget.Application.Queries.ListCategories;
using Budget.Application.Queries.ListLimits;
using Budget.Application.Queries.ListRepayments;
using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Web;

/// <summary>The saved values that a change overwrites or removes, and the record that a void takes out of the totals.</summary>
/// <param name="user">The caller bound to this call.</param>
/// <param name="queries">Reads the current record with the caller's access.</param>
internal sealed class BudgetLossReader(McpToolUser user, IQueryDispatcher queries) : IToolLossReader
{
    public IReadOnlyCollection<string> Tools { get; } = ["update_expense", "void_expense", "void_repayment", "set_limit", "clear_limit", "rename_account"];

    public async Task<ToolLoss> ReadAsync(string tool, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct) => tool switch
    {
        "update_expense" => await CorrectionAsync(await ExpenseAsync(arguments, ct), arguments, ct),
        "void_expense" => Loss(ToolLoss.Voided, await WithCategoryNamesAsync(WholeExpense(await ExpenseAsync(arguments, ct)), ct)),
        "void_repayment" => Loss(ToolLoss.Voided, await RepaymentAsync(arguments["repaymentId"].GetGuid(), ct)),
        "set_limit" => Loss(ToolLoss.Replaced, OtherLimit(await LimitAsync(arguments, ct), arguments)),
        "clear_limit" => Loss(ToolLoss.Cleared, new() { ["amount"] = await LimitAsync(arguments, ct) }),
        "rename_account" => Loss(ToolLoss.Replaced, OtherName(await AccountAsync(arguments["accountId"].GetGuid(), ct), arguments)),
        _ => throw new ArgumentOutOfRangeException(nameof(tool), tool, "Not a tool of this reader."),
    };

    private static ToolLoss Loss(string kind, Dictionary<string, object?> saved)
        => new(kind, saved
            .Where(field => field.Value is not (null or "" or string[] { Length: 0 }))
            .ToDictionary(field => field.Key, field => field.Value!));

    private Task<ExpenseDto> ExpenseAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
        => queries.SendAsync<GetExpenseQuery, ExpenseDto>(new GetExpenseQuery(user.AuthSubject(), arguments["expenseId"].GetGuid()), ct);

    private Task<AccountDto> AccountAsync(Guid id, CancellationToken ct)
        => queries.SendAsync<GetAccountQuery, AccountDto>(new GetAccountQuery(user.AuthSubject(), id), ct);

    private async Task<ToolLoss> CorrectionAsync(ExpenseDto expense, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
        => ToolLoss.Both(
            Loss(ToolLoss.Cleared, LeftOut(expense, arguments)),
            Loss(ToolLoss.Replaced, await WithCategoryNamesAsync(await OverwrittenAsync(expense, arguments, ct), ct)));

    // The names the household gave. A built-in category without one keeps its code, which the card translates.
    private async Task<Dictionary<string, object?>> WithCategoryNamesAsync(Dictionary<string, object?> saved, CancellationToken ct)
    {
        var code = saved.GetValueOrDefault("category") as string;
        var lines = saved.GetValueOrDefault("lines") as IReadOnlyList<ExpenseLineDto>;
        if (code is null && lines is null)
            return saved;

        IReadOnlyList<CategoryDto> categories = await queries.SendAsync<ListCategoriesQuery, IReadOnlyList<CategoryDto>>(
            new ListCategoriesQuery(user.AuthSubject()), ct);
        string Name(string category) => categories.FirstOrDefault(c => c.Code == category)?.Name ?? category;
        if (code is not null)
            saved["category"] = Name(code);
        if (lines is not null)
            saved["lines"] = lines.Select(line => line with { Category = Name(line.Category) }).ToList();
        return saved;
    }

    // Compared as UpdateExpenseCommandHandler reads the arguments. What is left out is in LeftOut or stays.
    private async Task<Dictionary<string, object?>> OverwrittenAsync(
        ExpenseDto expense, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        bool sameAmount = Money.TryParsePositive(Text(arguments, "amount"), out Money amount) && amount.ToString() == expense.Amount;
        bool sameDescription = string.IsNullOrWhiteSpace(Text(arguments, "description"))
            || (Expense.TryNormalizeDescription(Text(arguments, "description"), out string? description) && description == expense.Description);
        bool sameLines = SameLines(expense, arguments);
        Guid? payer = Id(arguments, "paidByPersonId");
        Guid? envelope = Id(arguments, "accountId");
        return new()
        {
            ["amount"] = sameAmount ? null : expense.Amount,
            ["occurredOn"] = arguments["occurredOn"].Deserialize<DateOnly>() == expense.OccurredOn ? null : expense.OccurredOn,
            ["category"] = sameLines ? null : OnlyCategory(expense),
            ["lines"] = sameLines ? null : SplitLines(expense),
            ["merchant"] = string.IsNullOrWhiteSpace(Text(arguments, "merchant")) || SameMerchant(expense, arguments) ? null : expense.Merchant,
            ["description"] = sameDescription ? null : expense.Description,
            ["fundingSource"] = IsOtherCode(arguments, "fundingSource", expense.FundingSource) ? expense.FundingSource : null,
            ["paidByPersonId"] = payer is null || payer == expense.PaidByPersonId ? null : expense.PaidByDisplayName,
            ["participantIds"] = OnlyAddsSharers(expense, arguments) ? Participants(expense.Shares) : null,
            ["accountId"] = envelope is null || envelope == expense.AccountId ? null : (await AccountAsync(expense.AccountId, ct)).Name,
        };
    }

    private static Dictionary<string, object?> OtherLimit(string? saved, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        bool same = Money.TryParseNonNegative(Text(arguments, "amount"), out Money sent) && sent.ToString() == saved;
        return new() { ["amount"] = same ? null : saved };
    }

    private static Dictionary<string, object?> OtherName(AccountDto account, IReadOnlyDictionary<string, JsonElement> arguments)
        => new() { ["name"] = Text(arguments, "name")?.Trim() == account.Name ? null : account.Name };

    private static Dictionary<string, object?> LeftOut(ExpenseDto expense, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        // Household funds have no payer and no shares. In every other case the tool keeps the payer or asks for one.
        string? funding = Text(arguments, "fundingSource");
        bool dropsPayer = string.Equals(funding?.Trim(), nameof(FundingSource.HouseholdFunds), StringComparison.OrdinalIgnoreCase);
        return new()
        {
            ["description"] = string.IsNullOrWhiteSpace(Text(arguments, "description")) ? expense.Description : null,
            // Left out, it stays; only a blank one clears it.
            ["merchant"] = Text(arguments, "merchant") is { } merchant && string.IsNullOrWhiteSpace(merchant) ? expense.Merchant : null,
            // Left out, it becomes Individual.
            ["fundingSource"] = funding is null && expense.FundingSource == nameof(FundingSource.HouseholdFunds) ? expense.FundingSource : null,
            ["paidByPersonId"] = dropsPayer ? expense.PaidByDisplayName : null,
            ["participantIds"] = dropsPayer ? Participants(expense.Shares) : Participants(NotSentAgain(expense, arguments)),
        };
    }

    private static Dictionary<string, object?> WholeExpense(ExpenseDto expense)
        => expense.IsVoided
            ? []
            : new()
            {
                ["amount"] = expense.Amount,
                ["occurredOn"] = expense.OccurredOn,
                ["category"] = OnlyCategory(expense),
                ["lines"] = SplitLines(expense),
                ["merchant"] = expense.Merchant,
                ["description"] = expense.Description,
                ["fundingSource"] = expense.FundingSource,
                ["paidByPersonId"] = expense.PaidByDisplayName,
                ["participantIds"] = Participants(expense.Shares),
            };

    private async Task<Dictionary<string, object?>> RepaymentAsync(Guid id, CancellationToken ct)
    {
        PagedList<RepaymentDto> found = await queries.SendAsync<ListRepaymentsQuery, PagedList<RepaymentDto>>(
            new ListRepaymentsQuery(user.AuthSubject(), RepaymentId: id), ct);
        RepaymentDto repayment = found.Items.SingleOrDefault() ?? throw new NotFoundException("Repayment", id);
        return repayment.IsVoided
            ? []
            : new()
            {
                ["amount"] = repayment.Amount,
                ["paidOn"] = repayment.PaidOn,
                ["fromPersonId"] = repayment.FromDisplayName,
                ["toPersonId"] = repayment.ToDisplayName,
                ["note"] = repayment.Note,
            };
    }

    private async Task<string?> LimitAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        // The list leaves out an envelope the caller may not see, which must not look like "no limit".
        AccountDto account = await AccountAsync(arguments["accountId"].GetGuid(), ct);
        IReadOnlyList<MonthlyLimitDto> limits = await queries.SendAsync<ListLimitsQuery, IReadOnlyList<MonthlyLimitDto>>(
            new ListLimitsQuery(user.AuthSubject(), arguments["month"].GetString()!), ct);
        return limits.SingleOrDefault(limit => limit.AccountId == account.Id)?.Amount;
    }

    // Without anyone the tool refuses the call.
    private static IEnumerable<ExpenseShareDto> NotSentAgain(ExpenseDto expense, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        Guid[] sent = SentSharers(arguments);
        return sent.Length == 0 ? [] : expense.Shares.Where(share => !sent.Contains(share.PersonId));
    }

    // With someone dropped, the ones who no longer share are listed as cleared.
    private static bool OnlyAddsSharers(ExpenseDto expense, IReadOnlyDictionary<string, JsonElement> arguments)
        => !NotSentAgain(expense, arguments).Any()
            && SentSharers(arguments).Except(expense.Shares.Select(share => share.PersonId)).Any();

    private static Guid[] SentSharers(IReadOnlyDictionary<string, JsonElement> arguments)
        => arguments.TryGetValue("participantIds", out JsonElement ids) ? ids.Deserialize<Guid[]>() ?? [] : [];

    private static string[] Participants(IEnumerable<ExpenseShareDto> shares)
        => [.. shares.Select(share => share.PersonDisplayName).Order(StringComparer.Ordinal)];

    private static string? OnlyCategory(ExpenseDto expense) => expense.Lines.Count == 1 ? expense.Category : null;

    private static IReadOnlyList<ExpenseLineDto>? SplitLines(ExpenseDto expense) => expense.Lines.Count > 1 ? expense.Lines : null;

    // Whether the category or lines that were sent leave the saved ones as they are. One category covers any amount.
    private static bool SameLines(ExpenseDto expense, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        ExpenseLineInput[] sent = arguments.TryGetValue("lines", out JsonElement lines)
            ? lines.Deserialize<ExpenseLineInput[]>(JsonSerializerOptions.Web) ?? []
            : [];
        if (sent.Length == 0)
            return !IsOtherCode(arguments, "category", expense.Category);
        if (sent.Length != expense.Lines.Count)
            return false;

        return sent.All(line => expense.Lines.Any(saved =>
            string.Equals(line?.Category?.Trim(), saved.Category, StringComparison.OrdinalIgnoreCase)
            && (sent.Length == 1 || (Money.TryParsePositive(line?.Amount, out Money amount) && amount.ToString() == saved.Amount))));
    }

    private static bool SameMerchant(ExpenseDto expense, IReadOnlyDictionary<string, JsonElement> arguments)
        => Merchant.TryNormalize(Text(arguments, "merchant"), out string? merchant) && merchant == expense.Merchant;

    private static bool IsOtherCode(IReadOnlyDictionary<string, JsonElement> arguments, string name, string saved)
        => Text(arguments, name) is { } sent && !string.Equals(sent.Trim(), saved, StringComparison.OrdinalIgnoreCase);

    private static Guid? Id(IReadOnlyDictionary<string, JsonElement> arguments, string name)
        => arguments.TryGetValue(name, out JsonElement value) ? value.Deserialize<Guid?>() : null;

    private static string? Text(IReadOnlyDictionary<string, JsonElement> arguments, string name)
        => arguments.TryGetValue(name, out JsonElement value) ? value.GetString() : null;
}
