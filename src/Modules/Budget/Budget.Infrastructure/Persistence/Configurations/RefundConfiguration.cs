namespace Budget.Infrastructure.Persistence.Configurations;

using Budget.Domain.Aggregates;
using Budget.Domain.Entities;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

/// <summary>EF Core mapping for <see cref="Refund"/> with its shares and category lines.</summary>
internal sealed class RefundConfiguration : IEntityTypeConfiguration<Refund>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Refund> builder)
    {
        builder.ToTable("refunds", t => t.HasCheckConstraint("ck_refunds_amount_range", "amount > 0 AND amount <= 9999999999.99"));

        builder.HasKey(x => x.Id);
        // Client-set: a refund added to a loaded expense must be INSERTed.
        builder.Property(x => x.Id).HasConversion(id => id.Value, v => RefundId.From(v)).ValueGeneratedNever().HasColumnName("id");
        builder.Property(x => x.ExpenseId).HasConversion(id => id.Value, v => ExpenseId.From(v)).HasColumnName("expense_id");
        builder.Property(x => x.BudgetId).HasConversion(id => id.Value, v => BudgetId.From(v)).HasColumnName("budget_id");
        builder.Property(x => x.Amount).HasColumnType("numeric(18,2)").HasColumnName("amount");
        builder.Property(x => x.ReceivedOn).HasColumnName("received_on");
        builder.Property(x => x.Note).HasMaxLength(Refund.MaxNoteLength).HasColumnName("note");
        builder.Property(x => x.AddedByPersonId).HasColumnName("added_by_person_id");
        builder.Property(x => x.AddedByDisplayName).IsRequired().HasMaxLength(200).HasColumnName("added_by_display_name");
        builder.Property(x => x.ClientRequestId).HasColumnName("client_request_id");
        builder.Property(x => x.Request).IsRequired().HasColumnName("request");
        builder.Property(x => x.CreatedAt).HasColumnName("created_at");
        builder.Property(x => x.Revision).HasColumnName("revision");
        builder.Property(x => x.IsVoided).HasColumnName("is_voided");
        builder.Property(x => x.VoidedAt).HasColumnName("voided_at");
        builder.Property(x => x.VoidReason).HasMaxLength(Expense.MaxReasonLength).HasColumnName("void_reason");
        builder.Property(x => x.VoidedByPersonId).HasColumnName("voided_by_person_id");
        builder.Property(x => x.VoidedByDisplayName).HasMaxLength(200).HasColumnName("voided_by_display_name");

        builder.HasIndex(x => new { x.BudgetId, x.AddedByPersonId, x.ClientRequestId }).IsUnique().HasDatabaseName("ux_refunds_request_identity");
        builder.HasIndex(x => new { x.BudgetId, x.ReceivedOn }).HasDatabaseName("ix_refunds_budget_date");

        builder.OwnsMany(x => x.Shares, share =>
        {
            share.ToTable("refund_shares", t => t.HasCheckConstraint("ck_refund_shares_amount", "amount >= 0"));
            share.WithOwner().HasForeignKey(s => s.RefundId);
            share.Property(s => s.RefundId).HasConversion(id => id.Value, v => RefundId.From(v)).HasColumnName("refund_id");
            share.HasKey(s => new { s.RefundId, s.PersonId });
            share.Property(s => s.PersonId).ValueGeneratedNever().HasColumnName("person_id");
            share.Property(s => s.PersonDisplayName).IsRequired().HasMaxLength(200).HasColumnName("person_display_name");
            share.Property(s => s.Amount).HasColumnType("numeric(18,2)").HasColumnName("amount");
        });
        builder.Navigation(x => x.Shares).UsePropertyAccessMode(PropertyAccessMode.Field);

        builder.OwnsMany(x => x.CategoryLines, line =>
        {
            line.ToTable("refund_category_lines", t => t.HasCheckConstraint("ck_refund_category_lines_amount", "amount > 0"));
            line.WithOwner().HasForeignKey(l => l.RefundId);
            line.Property(l => l.RefundId).HasConversion(id => id.Value, v => RefundId.From(v)).HasColumnName("refund_id");
            line.Property(l => l.Category).HasCategoryCodeConversion().ValueGeneratedNever().HasColumnName("category");
            line.HasKey(l => new { l.RefundId, l.Category });
            line.Property(l => l.Amount).HasColumnType("numeric(18,2)").HasColumnName("amount");
        });
        builder.Navigation(x => x.CategoryLines).UsePropertyAccessMode(PropertyAccessMode.Field);
    }
}
