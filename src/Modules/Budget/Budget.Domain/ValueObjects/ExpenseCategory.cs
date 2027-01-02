namespace Budget.Domain.ValueObjects;

/// <summary>
/// The categories every budget starts with. A household can rename, archive and add to them (<c>BudgetCategory</c>).
/// The order is frozen: expense history stores the number, so a new built-in category goes at the end.
/// </summary>
public enum ExpenseCategory
{
    /// <summary>Food and household supplies.</summary>
    Groceries,

    /// <summary>Rent, mortgage, repairs.</summary>
    Housing,

    /// <summary>Energy, water, internet, phone.</summary>
    Utilities,

    /// <summary>Fuel, tickets, car costs.</summary>
    Transport,

    /// <summary>Medical and pharmacy.</summary>
    Health,

    /// <summary>Entertainment and hobbies.</summary>
    Leisure,

    /// <summary>Courses, school costs.</summary>
    Education,

    /// <summary>Anything else.</summary>
    Other,
}
