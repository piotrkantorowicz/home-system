namespace DietPlanner.Domain.Repositories;

using DietPlanner.Domain.Ledgers;

/// <summary>Access to the meals planned for another person that they have not been told about yet.</summary>
public interface IPlannedMealNoticeRepository
{
    /// <summary>Stages a new notice; it is written when the unit of work commits.</summary>
    /// <param name="notice">The notice to add.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    Task AddAsync(PlannedMealNotice notice, CancellationToken ct = default);

    /// <summary>
    /// The notices, with the day each meal is planned for, of every planner who has planned nothing more for the same
    /// person after <paramref name="quietSinceUtc"/>. A deleted meal has no notice.
    /// </summary>
    /// <param name="quietSinceUtc">Start of the time without a new meal, UTC.</param>
    /// <param name="ct">Propagates cancellation to the storage call.</param>
    Task<IReadOnlyList<(PlannedMealNotice Notice, DateOnly MealDate)>> GetSettledAsync(DateTime quietSinceUtc, CancellationToken ct = default);

    /// <summary>Stages the removal of a notice. The commit fails when another run has removed it already.</summary>
    /// <param name="notice">The notice to remove.</param>
    void Remove(PlannedMealNotice notice);
}
