namespace DietPlanner.Domain.Services;

/// <summary>
/// Rounds an amount to the decimals its column holds, the way PostgreSQL does. Figures calculated before the save then
/// match the ones calculated from the stored row.
/// </summary>
public static class StoredAmount
{
    /// <summary>Rounds half away from zero; a positive amount never becomes zero.</summary>
    /// <param name="amount">The amount as entered.</param>
    /// <param name="decimals">Decimals the column holds.</param>
    /// <returns>The amount as it will be stored.</returns>
    public static decimal Round(decimal amount, int decimals)
    {
        decimal rounded = Math.Round(amount, decimals, MidpointRounding.AwayFromZero);
        return amount > 0 && rounded == 0 ? new decimal(1, 0, 0, false, (byte)decimals) : rounded;
    }
}
