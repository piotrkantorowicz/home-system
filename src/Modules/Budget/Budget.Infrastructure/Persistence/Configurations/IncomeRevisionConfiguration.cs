namespace Budget.Infrastructure.Persistence.Configurations;

using Budget.Domain.Aggregates;
using Budget.Domain.Entities;
using Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

internal sealed class IncomeRevisionConfiguration : IEntityTypeConfiguration<IncomeRevision>
{
    public void Configure(EntityTypeBuilder<IncomeRevision> builder)
    {
        builder.ToTable("income_revisions");

        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever().HasColumnName("id");
        builder.Property(x => x.IncomeId).HasConversion(id => id.Value, v => IncomeId.From(v)).HasColumnName("income_id");
        builder.Property(x => x.BudgetId).HasConversion(id => id.Value, v => BudgetId.From(v)).HasColumnName("budget_id");
        builder.Property(x => x.RevisionNumber).HasColumnName("revision_number");
        builder.Property(x => x.Operation).IsRequired().HasMaxLength(16).HasColumnName("operation");
        builder.Property(x => x.ActorPersonId).HasColumnName("actor_person_id");
        builder.Property(x => x.ActorDisplayName).IsRequired().HasMaxLength(200).HasColumnName("actor_display_name");
        builder.Property(x => x.Reason).HasMaxLength(Income.MaxReasonLength).HasColumnName("reason");
        builder.Property(x => x.ClientRequestId).HasColumnName("client_request_id");
        builder.Property(x => x.CreatedAt).HasColumnName("created_at");

        builder.HasIndex(x => new { x.IncomeId, x.RevisionNumber }).IsUnique();
        builder.HasIndex(x => new { x.BudgetId, x.ActorPersonId, x.ClientRequestId }).IsUnique()
            .HasDatabaseName("ux_income_revisions_request_identity");

        builder.ComplexProperty(x => x.Request, b => b.ToJson("request"));
        builder.ComplexProperty(x => x.Snapshot, b => b.ToJson("snapshot"));
    }
}
