namespace Budget.Application.Queries.PreviewStatementImport;

using System.Globalization;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Application.StatementImports;
using Budget.Domain.Aggregates;
using Budget.Domain.Exceptions;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;

/// <summary>
/// Classifies each statement row as a candidate (<c>New</c>, <c>AlreadyImported</c>,
/// <c>VoidedEarlier</c>,
/// <c>PossibleDuplicate</c>) or a skipped row (<c>bank-import.md</c> §3–§4). Read-only.
/// </summary>
internal sealed class PreviewStatementImportQueryHandler(BudgetAccessService access, IBudgetReadDbContext db)
    : IQueryHandler<PreviewStatementImportQuery, StatementPreviewDto>
{
    private const int DuplicateWindowDays = 2;
    private const int MaxMatches = 5;

    public async Task<StatementPreviewDto> HandleAsync(PreviewStatementImportQuery query, CancellationToken ct = default)
    {
        if (query.Content.Length > PreviewStatementImportQuery.MaxFileBytes)
            throw new CommandValidationException(nameof(PreviewStatementImportQuery),
                [new ValidationError("File", $"A statement file can be at most {PreviewStatementImportQuery.MaxFileBytes / 1024 / 1024} MiB.")]);

        var caller = await access.RequireAccessAsync(query.AuthSubject, ct);
        var budget = await db.Budgets.AsNoTracking()
            .Where(b => b.HouseholdId == caller.HouseholdId)
            .Select(b => new { b.Id, b.Currency })
            .FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Envelope", query.BudgetAccountId);

        var accountId = BudgetAccountId.From(query.BudgetAccountId);
        var account = await db.BudgetAccounts.AsNoTracking()
            .Where(a => a.BudgetId == budget.Id && a.Id == accountId)
            .VisibleTo(caller)
            .Select(a => new { a.Visibility, a.OwnerPersonId, a.IsArchived })
            .FirstOrDefaultAsync(ct) ?? throw new NotFoundException("Envelope", query.BudgetAccountId);
        if (account.IsArchived)
            throw new BudgetDomainException(Expense.ArchivedEnvelopeMessage);

        var statement = StatementParser.Parse(query.Content, budget.Currency);
        var keys = StatementSourceKey.ForAll(statement.Profile, caller.PersonId, statement.Transactions);
        var rows = statement.Transactions.Select((t, i) => (Transaction: t, Key: keys[i], Skip: StatementCandidateRules.SkipReason(t))).ToList();
        var candidates = rows.Where(r => r.Skip is null).ToList();

        var scope = Expense.ImportScopeOf(account.Visibility, account.OwnerPersonId);
        var imported = await AlreadyImportedAsync(budget.Id, scope, [.. candidates.Select(c => c.Key)], ct);
        var voided = await VoidedImportsAsync(budget.Id, caller, [.. candidates.Select(c => c.Key)], ct);
        var nearby = await NearbyExpensesAsync(caller, [.. candidates.Select(c => c.Transaction).Where(t => !t.IsForeignCurrency)], ct);
        var rules = await CategoryRulesAsync(budget.Id, scope, [.. candidates.Select(c => StatementText.MerchantKey(c.Transaction)).OfType<string>().Distinct()], ct);

        return new StatementPreviewDto(
            statement.Profile, statement.PeriodFrom, statement.PeriodTo, query.BudgetAccountId,
            [.. candidates.Select(c => ToCandidate(c.Transaction, c.Key, imported, voided, nearby, rules, caller))],
            [.. rows.Where(r => r.Skip is not null).Select(r => new StatementSkippedRowDto(
                r.Transaction.LineNumber, r.Transaction.TransactionDate, F(r.Transaction.Amount), r.Transaction.Currency,
                StatementText.BankDescription(r.Transaction), $"{r.Skip}"))],
            statement.HasOperationTypes,
            [.. statement.Issues.Select(i => new StatementIssueDto(i.LineNumber, i.Code.ToString()))]);
    }

    /// <summary>Keys already imported in this privacy scope — voided expenses excluded, so they can be imported again (§5.2).</summary>
    private async Task<HashSet<string>> AlreadyImportedAsync(BudgetId budgetId, string scope, string[] keys, CancellationToken ct)
        => keys.Length == 0
            ? []
            : [.. await db.Expenses.AsNoTracking()
                .Where(e => !e.IsVoided && e.BudgetId == budgetId && e.ImportScope == scope && keys.Contains(e.ImportSourceKey!))
                .Select(e => e.ImportSourceKey!)
                .ToListAsync(ct)];

    /// <summary>
    /// Keys whose earlier import was voided: importable, but only if the user asks for the row again. Looked up in
    /// every privacy scope the caller sees, because a row may have gone to another envelope than the default one;
    /// never in another adult's personal scope, which would reveal that the row exists there.
    /// </summary>
    private async Task<HashSet<string>> VoidedImportsAsync(BudgetId budgetId, BudgetCaller caller, string[] keys, CancellationToken ct)
    {
        if (keys.Length == 0)
            return [];

        string[] scopes =
        [
            .. caller.IsAdult ? new[] { Expense.HouseholdImportScope } : [],
            .. caller.PersonalOwnerIds.OfType<Guid>().Select(id => id.ToString()),
        ];
        return [.. await db.Expenses.AsNoTracking()
            .Where(e => e.IsVoided && e.BudgetId == budgetId && scopes.Contains(e.ImportScope!) && keys.Contains(e.ImportSourceKey!))
            .Select(e => e.ImportSourceKey!)
            .ToListAsync(ct)];
    }

    /// <summary>
    /// Categories learned for these merchants in this privacy scope (§5.1); exact match only. A rule for an archived
    /// category suggests nothing until the category is restored.
    /// </summary>
    private async Task<Dictionary<string, ExpenseCategoryCode>> CategoryRulesAsync(BudgetId budgetId, string scope, string[] merchantKeys, CancellationToken ct)
    {
        if (merchantKeys.Length == 0)
            return [];

        HashSet<string> active = [.. (await db.ReadCategoriesAsync(budgetId, ct)).Where(c => !c.IsArchived).Select(c => c.Code)];
        var rules = await db.CategoryRules.AsNoTracking()
            .Where(r => r.BudgetId == budgetId && r.ImportScope == scope && merchantKeys.Contains(r.MerchantKey))
            .Select(r => new { r.MerchantKey, r.Category })
            .ToListAsync(ct);
        return rules.Where(r => active.Contains(r.Category.Value)).ToDictionary(r => r.MerchantKey, r => r.Category);
    }

    /// <summary>
    /// Visible non-void expenses that could be the same purchase as a candidate: exact amount, date within
    /// two days. Category is deliberately not compared — a candidate's category is only a suggestion (§4.3).
    /// </summary>
    private async Task<List<ExpenseRow>> NearbyExpensesAsync(BudgetCaller caller, StatementTransaction[] candidates, CancellationToken ct)
    {
        if (candidates.Length == 0)
            return [];

        decimal[] amounts = [.. candidates.Select(c => -c.Amount).Distinct()];
        var from = candidates.Min(c => c.TransactionDate).AddDays(-DuplicateWindowDays);
        var to = candidates.Max(c => c.TransactionDate).AddDays(DuplicateWindowDays);

        return await db.VisibleTo(caller)
            .Where(e => !e.IsVoided && amounts.Contains(e.Amount) && e.OccurredOn >= from && e.OccurredOn <= to)
            .OrderBy(e => e.OccurredOn).ThenBy(e => e.Id)
            .Select(ExpenseReadExtensions.ToRow)
            .ToListAsync(ct);
    }

    private static StatementCandidateDto ToCandidate(
        StatementTransaction t, string key, HashSet<string> imported, HashSet<string> voided, List<ExpenseRow> nearby,
        Dictionary<string, ExpenseCategoryCode> rules, BudgetCaller caller)
    {
        var amount = -t.Amount;
        var kind = StatementCandidateRules.Kind(t);
        List<ExpenseRow> matches = imported.Contains(key) || t.IsForeignCurrency
            ? []
            : [.. nearby.Where(e => e.Amount == amount && Math.Abs(e.OccurredOn.DayNumber - t.TransactionDate.DayNumber) <= DuplicateWindowDays).Take(MaxMatches)];
        // A machine is not a merchant: its text often names the shop it stands in, whose rule must not be used or changed.
        var merchant = kind == StatementRowKind.Cash ? null : StatementText.MerchantKey(t);
        var status = "New";
        if (imported.Contains(key))
            status = "AlreadyImported";
        else if (voided.Contains(key))
            status = "VoidedEarlier";
        else if (matches.Count > 0)
            status = "PossibleDuplicate";

        return new StatementCandidateDto(
            t.LineNumber, key, t.TransactionDate, t.IsForeignCurrency ? null : F(amount), StatementText.ExpenseDescription(t), merchant,
            merchant is null ? null : StatementText.MerchantName(t),
            merchant is not null && rules.TryGetValue(merchant, out var category) ? category.Value : null, status,
            kind.ToString(), t.IsForeignCurrency ? F(amount) : null, t.IsForeignCurrency ? t.Currency : null,
            [.. matches.Select(m => m.ToDto(caller))]);
    }

    private static string F(decimal value) => value.ToString("F2", CultureInfo.InvariantCulture);
}
