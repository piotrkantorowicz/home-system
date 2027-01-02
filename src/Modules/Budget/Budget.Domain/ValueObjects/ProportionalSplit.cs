namespace Budget.Domain.ValueObjects;

/// <summary>Divides an amount in proportion to what each part has left, exact to the cent.</summary>
public static class ProportionalSplit
{
    /// <summary>
    /// Floors each proportional amount, then gives the leftover cents to the largest fractions; of equal ones the
    /// earlier part gets it. No part gets more than it has left, and the whole remainder gives every part all of it.
    /// </summary>
    /// <param name="total">Minor units to divide, at most the sum of <paramref name="remaining"/>.</param>
    /// <param name="remaining">Minor units left in each part, in tie-breaking order.</param>
    /// <returns>Minor units per part, in the same order.</returns>
    public static IReadOnlyList<long> Compute(long total, IReadOnlyList<long> remaining)
    {
        var sum = remaining.Sum();
        ArgumentOutOfRangeException.ThrowIfGreaterThan(total, sum);

        // The product of two amounts does not fit a long.
        var parts = remaining.Select((left, i) => (Index: i, Product: (Int128)total * left)).ToList();
        var result = parts.Select(p => (long)(p.Product / sum)).ToArray();
        var leftover = (int)(total - result.Sum());
        foreach (var (index, _) in parts.OrderByDescending(p => p.Product % sum).ThenBy(p => p.Index).Take(leftover))
            result[index]++;
        return result;
    }
}
