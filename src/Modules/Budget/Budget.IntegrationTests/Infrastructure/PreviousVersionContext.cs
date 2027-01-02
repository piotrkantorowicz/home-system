namespace Budget.IntegrationTests.Infrastructure;

using global::Budget.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

/// <summary>The revision mapping of the version before this change, with its JSON shapes.</summary>
internal sealed class PreviousVersionContext(DbContextOptions<PreviousVersionContext> options) : DbContext(options)
{
    public DbSet<PreviousRevision> Revisions => Set<PreviousRevision>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        var revision = modelBuilder.Entity<PreviousRevision>();
        revision.ToTable("expense_revisions");
        revision.Property(r => r.Id).HasColumnName("id");
        revision.Property(r => r.ExpenseId).HasColumnName("expense_id");
        revision.ComplexProperty(r => r.Request, b => b.ToJson("request"));
        revision.ComplexProperty(r => r.Snapshot, b =>
        {
            b.ToJson("snapshot");
            b.ComplexCollection(s => s.Shares);
        });
    }

    internal sealed class PreviousRevision
    {
        public Guid Id { get; init; }
        public Guid ExpenseId { get; init; }
        public PreviousRequest Request { get; init; } = default!;
        public PreviousSnapshot Snapshot { get; init; } = default!;
    }

    internal sealed record PreviousRequest(
        string Action,
        Guid AccountId,
        string Amount,
        ExpenseCategory Category,
        DateOnly OccurredOn,
        FundingSource FundingSource,
        Guid? PaidByPersonId,
        IReadOnlyList<Guid> ParticipantIds,
        Guid? ExpenseId = null,
        int? ExpectedRevision = null,
        string? Reason = null,
        string? Description = null);

    internal sealed record PreviousSnapshot
    {
        public required decimal Amount { get; init; }
        public required ExpenseCategory Category { get; init; }
        public required DateOnly OccurredOn { get; init; }
        public string? Description { get; init; }
        public required FundingSource FundingSource { get; init; }
        public Guid? PaidByPersonId { get; init; }
        public string? PaidByDisplayName { get; init; }
        public required Guid AddedByPersonId { get; init; }
        public required string AddedByDisplayName { get; init; }
        public bool IsVoided { get; init; }
        public required List<ShareSnapshot> Shares { get; init; }
    }
}
