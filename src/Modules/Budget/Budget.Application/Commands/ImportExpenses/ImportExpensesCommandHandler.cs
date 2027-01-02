namespace Budget.Application.Commands.ImportExpenses;

using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Application.StatementImports;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.Exceptions;
using Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Creates every row's expense in one commit, or none. Replay needs no receipt table: each row's revision 1
/// carries a request ID derived from the import's (<see cref="StatementRowRequestId"/>), so a retry finds them.
/// </summary>
internal sealed class ImportExpensesCommandHandler(
    BudgetAccessService access,
    IBudgetRepository budgets,
    IBudgetAccountRepository accounts,
    IExpenseRepository expenses,
    ICategoryRuleRepository categoryRules,
    IBudgetUnitOfWork unitOfWork,
    IBudgetReadDbContext db,
    TimeProvider clock) : ICommandHandler<ImportExpensesCommand, ImportExpensesResult>
{
    public async Task<ImportExpensesResult> HandleAsync(ImportExpensesCommand command, CancellationToken ct = default)
    {
        var caller = await access.RequireAccessAsync(command.AuthSubject, ct);
        var account = await accounts.LoadManageableAsync(budgets, caller, command.AccountId, ct);

        // Every row's envelope is authorised like the import's own, before anything is revealed about it.
        Dictionary<Guid, BudgetAccount> envelopes = new() { [command.AccountId] = account };
        foreach (var id in command.Rows.Select(r => r.AccountId).OfType<Guid>().Distinct().Where(id => id != command.AccountId))
            envelopes[id] = await accounts.LoadManageableAsync(budgets, caller, id, ct);

        // Shape was checked by ImportExpensesCommandValidator before the handler runs.
        var rows = command.Rows.Select(row => Normalize(
            envelopes[row.AccountId ?? command.AccountId], row, StatementRowRequestId.For(command.ClientRequestId, row.SourceKey))).ToList();

        // Authorised above; now recognise a retry before any current-roster, archive or duplicate validation.
        await expenses.LockRequestAsync(account.BudgetId, caller.PersonId, command.ClientRequestId, ct);
        var previous = (await expenses.FindRevisionsByRequestsAsync(account.BudgetId, caller.PersonId, [.. rows.Select(r => r.RequestId)], ct))
            .ToDictionary(r => r.ClientRequestId);
        if (previous.Count > 0)
        {
            return rows.All(r => previous.TryGetValue(r.RequestId, out var p) && p.Request.Matches(r.Request))
                ? new ImportExpensesResult([.. rows.Select(r => previous[r.RequestId].ExpenseId.Value)], Created: false)
                : throw new ConflictException("This request ID was already used for a different request.");
        }

        // An envelope problem, not a row one: checked here so the per-row catch below never labels it Rows[0].
        if (account.IsArchived && command.Rows.Any(r => (r.AccountId ?? command.AccountId) == command.AccountId))
            throw new BudgetDomainException(Expense.ArchivedEnvelopeMessage);

        await EnsureNotImportedAsync(account, rows, ct);

        var categories = await db.ReadCategoriesAsync(account.BudgetId, ct);
        var now = clock.GetUtcNow().UtcDateTime;
        List<Guid> ids = new(rows.Count);
        for (var i = 0; i < rows.Count; i++)
        {
            var (row, target, amount, requestId, request) = rows[i];
            Expense expense;
            try
            {
                var category = request.ResolveCategory();
                categories.EnsureUsable(category);
                var (paidBy, participants) = ExpenseParties.Resolve(caller, target, request.FundingSource, row.PaidByPersonId, row.ParticipantIds);
                expense = Expense.Create(
                    ExpenseId.New(), target, amount,
                    category, row.OccurredOn, request.FundingSource, paidBy, caller.Self, participants,
                    requestId, now, request.Description, row.SourceKey, request.Merchant);
            }
            catch (BudgetDomainException e)
            {
                // Same 0-based Rows[i] the validator uses, so the UI highlights one row for either error.
                throw new BudgetDomainException($"Rows[{i}]: {e.Message}") { Code = e.Code, Extensions = e.Extensions };
            }

            await expenses.AddAsync(expense, ct);
            ids.Add(expense.Id.Value);
        }

        foreach (var scope in rows.GroupBy(r => ScopeOf(r.Account)))
            await LearnCategoriesAsync(account.BudgetId, scope.Key, scope, now, ct);
        await unitOfWork.CommitAsync(ct);
        return new ImportExpensesResult(ids, Created: true);
    }

    /// <summary>
    /// Locks each privacy scope the rows go to, in a fixed order, and rejects rows already imported there.
    /// The preview answered for the import's envelope only, so a hit in another scope names its row.
    /// </summary>
    private async Task EnsureNotImportedAsync(BudgetAccount account, List<PendingRow> rows, CancellationToken ct)
    {
        foreach (var scope in rows.GroupBy(r => ScopeOf(r.Account)).OrderBy(g => g.Key, StringComparer.Ordinal))
        {
            await expenses.LockImportScopeAsync(account.BudgetId, scope.Key, ct);
            if (!await expenses.AnyImportedAsync(account.BudgetId, scope.Key, [.. scope.Select(r => r.Row.SourceKey)], ct))
                continue;

            if (scope.Key != ScopeOf(account))
            {
                foreach (var pending in scope)
                {
                    if (await expenses.AnyImportedAsync(account.BudgetId, scope.Key, [pending.Row.SourceKey], ct))
                        throw new BudgetDomainException($"Rows[{rows.IndexOf(pending)}]: This row is already imported into that envelope.");
                }
            }

            throw new ConflictException("Some of these rows were imported since the preview. Preview the statement again.");
        }
    }

    private static string ScopeOf(BudgetAccount account) => Expense.ImportScopeOf(account.Visibility, account.OwnerPersonId);

    /// <summary>
    /// Upserts the merchant → category rule for every row that names a merchant (§5.1); within one import
    /// the last row wins. Safe without its own lock: the caller holds the import-scope lock.
    /// </summary>
    private async Task LearnCategoriesAsync(
        BudgetId budgetId, string scope, IEnumerable<PendingRow> rows,
        DateTime now, CancellationToken ct)
    {
        Dictionary<string, ExpenseCategoryCode> chosen = [];
        foreach (var (row, _, _, _, request) in rows)
        {
            if (row.MerchantKey is not null && Merchant.KeyOf(row.MerchantKey) is { } merchant)
                chosen[merchant] = request.ResolveCategory();
        }

        if (chosen.Count == 0)
            return;

        var existing = (await categoryRules.GetAsync(budgetId, scope, chosen.Keys, ct)).ToDictionary(r => r.MerchantKey);
        foreach (var (merchant, category) in chosen)
        {
            if (existing.TryGetValue(merchant, out var rule))
                rule.Learn(category, now);
            else
                await categoryRules.AddAsync(CategoryRule.Create(CategoryRuleId.New(), budgetId, scope, merchant, category, now), ct);
        }
    }

    /// <summary>The row's normalised request, as stored on its revision and compared on replay.</summary>
    private static PendingRow Normalize(BudgetAccount account, ImportExpenseRow row, Guid requestId)
    {
        if (!Money.TryParsePositive(row.Amount, out var amount))
            throw new InvalidOperationException("Unvalidated amount.");
        if (!ExpenseCategoryCode.TryParse(row.Category, out var category))
            throw new InvalidOperationException("Unvalidated category.");
        var funding = row.FundingSource is null
            ? FundingSource.Individual
            : Enum.Parse<FundingSource>(row.FundingSource.Trim(), ignoreCase: true);
        var payerId = account.Visibility == AccountVisibility.Personal ? account.OwnerPersonId : row.PaidByPersonId;

        _ = Merchant.TryNormalize(row.Merchant, out var merchant);

        return new PendingRow(row, account, amount, requestId, new ExpenseRequest(
            "Import", account.Id.Value, amount.ToString(), category.LegacyCategory,
            row.OccurredOn, funding, payerId, [.. (row.ParticipantIds ?? []).Order()], Description: Expense.NormalizeDescription(row.Description),
            CategoryCode: category.Value, Merchant: merchant));
    }

    /// <summary>A row with its envelope and normalised request.</summary>
    private sealed record PendingRow(
        ImportExpenseRow Row, BudgetAccount Account, Money Amount, Guid RequestId, ExpenseRequest Request);
}
