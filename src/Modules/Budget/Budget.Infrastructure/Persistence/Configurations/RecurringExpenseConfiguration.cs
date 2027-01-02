namespace Budget.Infrastructure.Persistence.Configurations;

using Budget.Domain.Aggregates;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

/// <summary>EF Core mapping for <see cref="RecurringExpense"/>, its participants and its decided entries.</summary>
internal sealed class RecurringExpenseConfiguration : IEntityTypeConfiguration<RecurringExpense>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<RecurringExpense> builder)
    {
        builder.ToTable("recurring_expenses", t =>
        {
            t.HasCheckConstraint("ck_recurring_expenses_amount_range", "amount > 0 AND amount <= 9999999999.99");
            t.HasCheckConstraint("ck_recurring_expenses_payer_matches_funding", "(funding_source = 'HouseholdFunds') = (paid_by_person_id IS NULL)");
        });

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasConversion(id => id.Value, v => RecurringExpenseId.From(v)).HasColumnName("id");
        builder.Property(x => x.BudgetId).HasConversion(id => id.Value, v => BudgetId.From(v)).HasColumnName("budget_id");
        builder.Property(x => x.BudgetAccountId).HasConversion(id => id.Value, v => BudgetAccountId.From(v)).HasColumnName("budget_account_id");

        // Composite FK: the envelope must belong to the same budget.
        builder.HasOne<BudgetAccount>().WithMany()
            .HasForeignKey(x => new { x.BudgetAccountId, x.BudgetId })
            .HasPrincipalKey(a => new { a.Id, a.BudgetId })
            .OnDelete(DeleteBehavior.Restrict);

        builder.Property(x => x.Amount).HasColumnType("numeric(18,2)").HasColumnName("amount");
        builder.Property(x => x.Category).HasCategoryCodeConversion().HasColumnName("category");
        builder.Property(x => x.Description).HasMaxLength(Expense.MaxDescriptionLength).HasColumnName("description");
        builder.Property(x => x.Merchant).HasMaxLength(Merchant.MaxLength).HasColumnName("merchant");
        builder.Property(x => x.FundingSource).HasConversion<string>().HasMaxLength(16).HasColumnName("funding_source");
        builder.Property(x => x.PaidByPersonId).HasColumnName("paid_by_person_id");
        builder.Property(x => x.PaidByDisplayName).HasMaxLength(200).HasColumnName("paid_by_display_name");
        builder.Property(x => x.Interval).HasConversion<string>().HasMaxLength(16).HasColumnName("interval");
        builder.Property(x => x.StartsOn).HasColumnName("starts_on");
        builder.Property(x => x.EndsOn).HasColumnName("ends_on");
        builder.Property(x => x.PausedOn).HasColumnName("paused_on");
        builder.Property(x => x.AddedByPersonId).HasColumnName("added_by_person_id");
        builder.Property(x => x.AddedByDisplayName).IsRequired().HasMaxLength(200).HasColumnName("added_by_display_name");
        builder.Property(x => x.ClientRequestId).HasColumnName("client_request_id");
        builder.Property(x => x.Request).IsRequired().HasColumnName("request");
        builder.Property(x => x.CreatedAt).HasColumnName("created_at");
        builder.Property(x => x.Revision).HasColumnName("revision");

        // Maps to PostgreSQL's xmin system column — no schema change. See RecurringExpense.Version.
        builder.Property(x => x.Version).IsRowVersion();

        builder.HasIndex(x => new { x.BudgetId, x.AddedByPersonId, x.ClientRequestId }).IsUnique().HasDatabaseName("ux_recurring_expenses_request");

        builder.OwnsMany(x => x.Participants, participant =>
        {
            participant.ToTable("recurring_expense_participants");
            participant.WithOwner().HasForeignKey(p => p.RecurringExpenseId);
            participant.Property(p => p.RecurringExpenseId)
                .HasConversion(id => id.Value, v => RecurringExpenseId.From(v)).HasColumnName("recurring_expense_id");
            participant.HasKey(p => new { p.RecurringExpenseId, p.PersonId });
            participant.Property(p => p.PersonId).ValueGeneratedNever().HasColumnName("person_id"); // client-set: a new row must be INSERTed
            participant.Property(p => p.PersonDisplayName).IsRequired().HasMaxLength(200).HasColumnName("person_display_name");
        });
        builder.Navigation(x => x.Participants).UsePropertyAccessMode(PropertyAccessMode.Field);

        builder.OwnsMany(x => x.Entries, entry =>
        {
            entry.ToTable("recurring_entries", t =>
                t.HasCheckConstraint("ck_recurring_entries_expense_matches_status", "(status = 'Confirmed') = (expense_id IS NOT NULL)"));
            entry.WithOwner().HasForeignKey(e => e.RecurringExpenseId);
            entry.Property(e => e.RecurringExpenseId)
                .HasConversion(id => id.Value, v => RecurringExpenseId.From(v)).HasColumnName("recurring_expense_id");
            entry.Property(e => e.DueOn).ValueGeneratedNever().HasColumnName("due_on"); // client-set, like a participant
            entry.HasKey(e => new { e.RecurringExpenseId, e.DueOn });
            entry.Property(e => e.Status).HasConversion<string>().HasMaxLength(16).HasColumnName("status");
            entry.Property(e => e.ExpenseId)
                .HasConversion(id => id!.Value, v => ExpenseId.From(v)).HasColumnName("expense_id");
            entry.Property(e => e.DecidedByPersonId).HasColumnName("decided_by_person_id");
            entry.Property(e => e.DecidedAt).HasColumnName("decided_at");
            entry.HasOne<Expense>().WithMany().HasForeignKey(e => e.ExpenseId).OnDelete(DeleteBehavior.Restrict);
            entry.HasIndex(e => e.ExpenseId).IsUnique().HasDatabaseName("ux_recurring_entries_expense");
        });
        builder.Navigation(x => x.Entries).UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}
