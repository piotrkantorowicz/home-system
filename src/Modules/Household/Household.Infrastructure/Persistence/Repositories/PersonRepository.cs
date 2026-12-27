namespace Household.Infrastructure.Persistence.Repositories;

using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;
using Microsoft.EntityFrameworkCore;

internal sealed class PersonRepository : IPersonRepository
{
    private readonly HouseholdDbContext _dbContext;

    public PersonRepository(HouseholdDbContext dbContext) => _dbContext = dbContext;

    public async Task LockAuthSubjectAsync(string authSubject, CancellationToken ct = default)
        => await _dbContext.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({authSubject}, 0))", ct);

    public Task<Person?> GetByIdAsync(PersonId id, CancellationToken ct = default)
        => _dbContext.Persons.FirstOrDefaultAsync(p => p.Id == id, ct);

    public Task<Person?> GetByAuthSubjectAsync(string authSubject, CancellationToken ct = default)
        => _dbContext.Persons.FirstOrDefaultAsync(p => p.AuthSubject == authSubject, ct);

    public Task<Person?> GetByEmailAsync(PersonEmail email, CancellationToken ct = default)
        => WithoutFormerManagedMembers()
            .Where(p => p.Email != null && p.Email.Value == email.Value)
            .OrderBy(p => p.IsManaged)
            .FirstOrDefaultAsync(ct);

    public Task<Person?> GetManagedByEmailAsync(PersonEmail email, CancellationToken ct = default)
        => WithoutFormerManagedMembers().FirstOrDefaultAsync(
            p => p.IsManaged && p.AuthSubject == null && p.TakeoverAccountId == null && p.Email != null && p.Email.Value == email.Value, ct);

    public async Task<IReadOnlyList<Person>> GetManagedAsync(
        IReadOnlyCollection<PersonId> ids, CancellationToken ct = default)
        => await _dbContext.Persons.Where(p => ids.Contains(p.Id) && p.IsManaged).ToListAsync(ct);

    public async Task<IReadOnlyList<Person>> GetOthersByEmailAsync(
        PersonEmail email, PersonId personId, CancellationToken ct = default)
        => await WithoutFormerManagedMembers()
            .Where(p => p.Id != personId && p.Email != null && p.Email.Value == email.Value)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<string>> GetAuthSubjectsByEmailAsync(PersonEmail email, CancellationToken ct = default)
        => await _dbContext.Persons
            .Where(p => p.AuthSubject != null && p.Email != null && p.Email.Value == email.Value)
            .OrderBy(p => p.AuthSubject)
            .Select(p => p.AuthSubject!) // the filter above leaves no null
            .ToListAsync(ct);

    public async Task<IReadOnlyList<Person>> GetTakeoverRequestsAsync(PersonId accountId, CancellationToken ct = default)
        => await _dbContext.Persons.Where(p => p.IsManaged && p.TakeoverAccountId == accountId).ToListAsync(ct);

    public async Task AddAsync(Person person, CancellationToken ct = default)
        => await _dbContext.Persons.AddAsync(person, ct);

    /// <summary>Nobody signs in as a managed person without a household, so an address they still have is free.</summary>
    private IQueryable<Person> WithoutFormerManagedMembers()
        => _dbContext.Persons.Where(p => !p.IsManaged || _dbContext.Households.Any(h => h.Members.Any(m => m.PersonId == p.Id)));
}
