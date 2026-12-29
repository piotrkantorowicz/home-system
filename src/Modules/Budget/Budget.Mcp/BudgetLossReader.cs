namespace Budget.Mcp;

using System.Text.Json;
using Budget.Application.Queries.GetAccount;
using Budget.Application.Queries.GetExpense;
using Budget.Application.Queries.ListLimits;
using Budget.Application.Queries.ListRepayments;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Core.Pagination;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Web;

/// <summary>The saved values that a correction or a cleared limit removes, and the record that a void takes out of the totals.</summary>
/// <param name="user">The caller bound to this call.</param>
/// <param name="queries">Reads the current record with the caller's access.</param>
internal sealed class BudgetLossReader(McpToolUser user, IQueryDispatcher queries) : IToolLossReader
{
    public IReadOnlyCollection<string> Tools { get; } = ["update_expense", "void_expense", "void_repayment", "clear_limit"];

    public async Task<ToolLoss> ReadAsync(string tool, IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct) => tool switch
    {
        "update_expense" => Loss(ToolLoss.Cleared, LeftOut(await ExpenseAsync(arguments, ct), arguments)),
        "void_expense" => Loss(ToolLoss.Voided, WholeExpense(await ExpenseAsync(arguments, ct))),
        "void_repayment" => Loss(ToolLoss.Voided, await RepaymentAsync(arguments["repaymentId"].GetGuid(), ct)),
        "clear_limit" => Loss(ToolLoss.Cleared, await LimitAsync(arguments, ct)),
        _ => throw new ArgumentOutOfRangeException(nameof(tool), tool, "Not a tool of this reader."),
    };

    private static ToolLoss Loss(string kind, Dictionary<string, object?> saved)
        => new(kind, saved
            .Where(field => field.Value is not (null or "" or string[] { Length: 0 }))
            .ToDictionary(field => field.Key, field => field.Value!));

    private Task<ExpenseDto> ExpenseAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
        => queries.SendAsync<GetExpenseQuery, ExpenseDto>(new GetExpenseQuery(user.AuthSubject(), arguments["expenseId"].GetGuid()), ct);

    private static Dictionary<string, object?> LeftOut(ExpenseDto expense, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        // Household funds have no payer and no shares. In every other case the tool keeps the payer or asks for one.
        string? funding = Text(arguments, "fundingSource");
        bool dropsPayer = string.Equals(funding?.Trim(), nameof(FundingSource.HouseholdFunds), StringComparison.OrdinalIgnoreCase);
        return new()
        {
            ["description"] = string.IsNullOrWhiteSpace(Text(arguments, "description")) ? expense.Description : null,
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
                ["category"] = expense.Category,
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

    private async Task<Dictionary<string, object?>> LimitAsync(IReadOnlyDictionary<string, JsonElement> arguments, CancellationToken ct)
    {
        // The list leaves out an envelope the caller may not see, which must not look like "no limit".
        AccountDto account = await queries.SendAsync<GetAccountQuery, AccountDto>(new GetAccountQuery(user.AuthSubject(), arguments["accountId"].GetGuid()), ct);
        IReadOnlyList<MonthlyLimitDto> limits = await queries.SendAsync<ListLimitsQuery, IReadOnlyList<MonthlyLimitDto>>(
            new ListLimitsQuery(user.AuthSubject(), arguments["month"].GetString()!), ct);
        return new() { ["amount"] = limits.SingleOrDefault(limit => limit.AccountId == account.Id)?.Amount };
    }

    // Without anyone the tool refuses the call.
    private static IEnumerable<ExpenseShareDto> NotSentAgain(ExpenseDto expense, IReadOnlyDictionary<string, JsonElement> arguments)
    {
        Guid[] sent = arguments.TryGetValue("participantIds", out JsonElement ids) ? ids.Deserialize<Guid[]>() ?? [] : [];
        return sent.Length == 0 ? [] : expense.Shares.Where(share => !sent.Contains(share.PersonId));
    }

    private static string[] Participants(IEnumerable<ExpenseShareDto> shares)
        => [.. shares.Select(share => share.PersonDisplayName).Order(StringComparer.Ordinal)];

    private static string? Text(IReadOnlyDictionary<string, JsonElement> arguments, string name)
        => arguments.TryGetValue(name, out JsonElement value) ? value.GetString() : null;
}
