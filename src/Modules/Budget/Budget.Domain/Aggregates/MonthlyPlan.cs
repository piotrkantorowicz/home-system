namespace Budget.Domain.Aggregates;

using global::Budget.Domain.Entities;
using global::Budget.Domain.Exceptions;
using global::Budget.Domain.ValueObjects;
using Shared.Abstractions.Core.Domain;

/// <summary>
/// What the money of one calendar month is for, by category: the household's shared plan, or one person's own.
/// Every amount is optional and typed by hand. Going over the plan only warns, and limits are independent of it.
/// </summary>
public sealed class MonthlyPlan : AggregateRoot<MonthlyPlanId>
{
    private readonly List<PlannedCategory> _categories = [];

    private MonthlyPlan() { }

    /// <summary>Saves a month's first plan.</summary>
    /// <param name="id">Identifier for the new plan.</param>
    /// <param name="budgetId">The budget.</param>
    /// <param name="ownerPersonId">Whose own plan it is; <see langword="null"/> for the shared plan.</param>
    /// <param name="month">The calendar month.</param>
    /// <param name="amounts">The planned amounts.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="BudgetDomainException">An amount does not belong to this kind of plan.</exception>
    public static MonthlyPlan Create(
        MonthlyPlanId id, BudgetId budgetId, Guid? ownerPersonId, BudgetMonth month, PlannedAmounts amounts, DateTime now)
    {
        var plan = new MonthlyPlan
        {
            Id = id,
            BudgetId = budgetId,
            OwnerPersonId = ownerPersonId,
            MonthStart = month.Start,
        };
        plan.Apply(amounts, now);
        return plan;
    }

    /// <summary>Replaces the whole plan: an amount that is missing in <paramref name="amounts"/> is cleared.</summary>
    /// <param name="amounts">The planned amounts.</param>
    /// <param name="expectedRevision">The revision the caller last saw.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <exception cref="ConflictException">The plan changed since <paramref name="expectedRevision"/>.</exception>
    /// <exception cref="BudgetDomainException">An amount does not belong to this kind of plan.</exception>
    public void Change(PlannedAmounts amounts, int expectedRevision, DateTime now)
    {
        if (Revision != expectedRevision)
            throw new ConflictException("This plan was changed by someone else. Reload and try again.");

        Apply(amounts, now);
    }

    /// <summary>Takes over what <paramref name="source"/> plans and this plan leaves empty. What is set here stays.</summary>
    /// <param name="source">What another month plans.</param>
    /// <param name="now">Current time, UTC.</param>
    /// <returns>Whether anything was empty and is filled now. Without a change the revision stays.</returns>
    public bool FillFrom(PlannedAmounts source, DateTime now)
    {
        var current = Amounts;
        var missing = source.Categories.Where(c => !current.Categories.ContainsKey(c.Key)).ToList();
        var filled = new PlannedAmounts(
            current.ExpectedIncome ?? source.ExpectedIncome,
            current.ExpectedContributions ?? source.ExpectedContributions,
            current.ToSharedCosts ?? source.ToSharedCosts,
            current.Categories.Concat(missing).ToDictionary());
        if (missing.Count == 0
            && filled.ExpectedIncome == current.ExpectedIncome
            && filled.ExpectedContributions == current.ExpectedContributions
            && filled.ToSharedCosts == current.ToSharedCosts)
        {
            return false;
        }

        Apply(filled, now);
        return true;
    }

    private void Apply(PlannedAmounts amounts, DateTime now)
    {
        if (OwnerPersonId is null && amounts.ToSharedCosts is not null)
            throw new BudgetDomainException("Only a person's own plan sets money aside for shared costs.");
        if (OwnerPersonId is not null && amounts.ExpectedContributions is not null)
            throw new BudgetDomainException("Only the shared plan has expected contributions.");

        ExpectedIncome = amounts.ExpectedIncome?.Amount;
        ExpectedContributions = amounts.ExpectedContributions?.Amount;
        ToSharedCosts = amounts.ToSharedCosts?.Amount;

        _categories.RemoveAll(c => !amounts.Categories.ContainsKey(c.Category));
        foreach (var (category, amount) in amounts.Categories)
        {
            if (_categories.Find(c => c.Category == category) is { } planned)
                planned.Change(amount);
            else
                _categories.Add(new PlannedCategory(Id, category, amount));
        }

        Revision++;
        UpdatedAt = now;
    }

    /// <summary>Everything this plan sets.</summary>
    public PlannedAmounts Amounts => new(
        ToMoney(ExpectedIncome), ToMoney(ExpectedContributions), ToMoney(ToSharedCosts),
        _categories.ToDictionary(c => c.Category, c => Money.FromDecimal(c.Amount)));

    private static Money? ToMoney(decimal? amount) => amount is { } value ? Money.FromDecimal(value) : null;

    /// <summary>The budget.</summary>
    public BudgetId BudgetId { get; private set; } = default!;

    /// <summary>Whose own plan it is, private like their income; <see langword="null"/> for the shared plan (immutable).</summary>
    public Guid? OwnerPersonId { get; private set; }

    /// <summary>First day of the planned month.</summary>
    public DateOnly MonthStart { get; private set; }

    /// <summary>Income expected in this plan's scope.</summary>
    public decimal? ExpectedIncome { get; private set; }

    /// <summary>Shared plan only: what the adults are expected to pay in, as one sum without names.</summary>
    public decimal? ExpectedContributions { get; private set; }

    /// <summary>Own plan only: what the person sets aside for shared costs. Never compared with the shared plan.</summary>
    public decimal? ToSharedCosts { get; private set; }

    /// <summary>Increases by one on every change.</summary>
    public int Revision { get; private set; }

    /// <summary>Last change, UTC.</summary>
    public DateTime UpdatedAt { get; private set; }

    /// <summary>Concurrency token mapped to PostgreSQL's <c>xmin</c>; never set by domain logic.</summary>
    public uint Version { get; }

    /// <summary>The planned categories, in no particular order.</summary>
    public IReadOnlyCollection<PlannedCategory> Categories => _categories;
}
