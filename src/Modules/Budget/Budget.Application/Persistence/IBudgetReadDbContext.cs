namespace Budget.Application.Persistence;

using Budget.Domain.Aggregates;
using Budget.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using BudgetAggregate = Budget.Domain.Aggregates.Budget;

/// <summary>
/// Read-side surface over the module's <c>DbContext</c>. Query handlers project with
/// <c>AsNoTracking()</c> + <c>Select()</c> — they never load aggregates.
/// </summary>
public interface IBudgetReadDbContext
{
    /// <summary>Every household's budget.</summary>
    DbSet<BudgetAggregate> Budgets { get; }

    /// <summary>Every envelope, in every budget.</summary>
    DbSet<BudgetAccount> BudgetAccounts { get; }

    /// <summary>Every expense, in every budget.</summary>
    DbSet<Expense> Expenses { get; }

    /// <summary>Refunds with their shares and category lines, voided ones included.</summary>
    DbSet<Refund> Refunds { get; }

    /// <summary>Every expense revision, in every budget.</summary>
    DbSet<ExpenseRevision> ExpenseRevisions { get; }

    /// <summary>Every merchant → category rule learned from imports, in every budget.</summary>
    DbSet<CategoryRule> CategoryRules { get; }

    /// <summary>Every category a household added or changed, in every budget.</summary>
    DbSet<BudgetCategory> BudgetCategories { get; }

    /// <summary>Every monthly limit, in every budget.</summary>
    DbSet<MonthlyLimit> MonthlyLimits { get; }

    /// <summary>Every monthly plan with its categories, in every budget.</summary>
    DbSet<MonthlyPlan> MonthlyPlans { get; }

    /// <summary>Every recorded income, in every budget.</summary>
    DbSet<Income> Incomes { get; }

    /// <summary>Every income revision, in every budget.</summary>
    DbSet<IncomeRevision> IncomeRevisions { get; }

    /// <summary>Every recorded repayment, in every budget.</summary>
    DbSet<Settlement> Settlements { get; }

    /// <summary>Recurring expenses with their participants and decided entries.</summary>
    DbSet<RecurringExpense> RecurringExpenses { get; }
}
