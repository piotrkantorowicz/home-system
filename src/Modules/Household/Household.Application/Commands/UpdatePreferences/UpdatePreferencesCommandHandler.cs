namespace Household.Application.Commands.UpdatePreferences;

using Household.Application.Queries.GetPreferences;
using Household.Domain.Abstractions;
using Household.Domain.Aggregates;
using Household.Domain.ValueObjects;
using Shared.Abstractions.Cqrs;

internal sealed class UpdatePreferencesCommandHandler(
    IUserPreferencesRepository repository,
    IPersonRepository persons,
    IHouseholdUnitOfWork unitOfWork,
    TimeProvider clock)
    : ICommandHandler<UpdatePreferencesCommand, PreferencesDto>
{
    public async Task<PreferencesDto> HandleAsync(UpdatePreferencesCommand command, CancellationToken ct = default)
    {
        // Two first saves of one account would both add a row. The lock of the account makes the second one wait.
        await persons.LockAuthSubjectAsync(command.AuthSubject, ct);
        var id = new UserPreferencesId(command.AuthSubject);
        var preferences = await repository.GetAsync(id, ct);
        if (command.Changes.IsEmpty)
            return PreferencesDto.From(preferences);

        var now = clock.GetUtcNow().UtcDateTime;
        if (preferences is null)
        {
            preferences = UserPreferences.Create(id, now);
            await repository.AddAsync(preferences, ct);
        }

        preferences.Apply(command.Changes, command.FillOnly, now);
        await unitOfWork.CommitAsync(ct);

        return PreferencesDto.From(preferences);
    }
}
