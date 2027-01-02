namespace Budget.Infrastructure.Persistence;

using Budget.Application.Persistence;
using Budget.Domain.Abstractions;
using Budget.Domain.Aggregates;
using Budget.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Shared.Infrastructure.Messaging.Ef.Inbox;
using Shared.Infrastructure.Messaging.Ef.Outbox;
using BudgetAggregate = Budget.Domain.Aggregates.Budget;

internal sealed class BudgetDbContext : DbContext, IBudgetUnitOfWork, IBudgetReadDbContext
{
    public BudgetDbContext(DbContextOptions<BudgetDbContext> options) : base(options) { }

    public DbSet<BudgetAggregate> Budgets => Set<BudgetAggregate>();
    public DbSet<BudgetAccount> BudgetAccounts => Set<BudgetAccount>();
    public DbSet<Income> Incomes => Set<Income>();
    public DbSet<IncomeRevision> IncomeRevisions => Set<IncomeRevision>();
    public DbSet<Settlement> Settlements => Set<Settlement>();

    /// <summary>Recurring expenses with their participants and decided entries.</summary>
    public DbSet<RecurringExpense> RecurringExpenses => Set<RecurringExpense>();
    public DbSet<MonthlyLimit> MonthlyLimits => Set<MonthlyLimit>();
    public DbSet<MonthlyPlan> MonthlyPlans => Set<MonthlyPlan>();
    public DbSet<Expense> Expenses => Set<Expense>();

    /// <summary>Refunds with their shares and category lines, voided ones included.</summary>
    public DbSet<Refund> Refunds => Set<Refund>();
    public DbSet<ExpenseRevision> ExpenseRevisions => Set<ExpenseRevision>();
    public DbSet<BudgetCategory> BudgetCategories => Set<BudgetCategory>();
    public DbSet<CategoryRule> CategoryRules => Set<CategoryRule>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(BudgetDbContext).Assembly);
        modelBuilder.ApplyConfiguration(new OutboxMessageEntityConfiguration());
        modelBuilder.ApplyConfiguration(new InboxMessageEntityConfiguration());
        base.OnModelCreating(modelBuilder);
    }

    public async Task CommitAsync(CancellationToken ct = default)
        => await SaveChangesAsync(ct);
}
