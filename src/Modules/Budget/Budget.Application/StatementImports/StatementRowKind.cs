namespace Budget.Application.StatementImports;

/// <summary>What an importable statement row is (<c>planning.md</c> §10).</summary>
internal enum StatementRowKind
{
    /// <summary>An ordinary payment.</summary>
    Expense,

    /// <summary>Cash taken out. The user decides, because cash purchases entered by hand would count twice.</summary>
    Cash,
}
