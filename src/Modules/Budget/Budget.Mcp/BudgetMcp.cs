namespace Budget.Mcp;

using Microsoft.Extensions.DependencyInjection;
using Shared.Infrastructure.Web;

/// <summary>
/// Budget's MCP surface: the OAuth scopes its tools require and the tool registration the host
/// composes into its MCP server. Tools are transport endpoints; they call the dispatchers and never the
/// handlers or the database directly.
/// </summary>
public static class BudgetMcp
{
    /// <summary>Read envelopes, expenses and monthly summaries.</summary>
    public const string ReadScope = "mcp:budget:read";

    /// <summary>Record and correct expenses, manage envelopes, limits and repayments.</summary>
    public const string WriteScope = "mcp:budget:write";

    /// <summary>Execute a bank statement import of up to 1000 expenses; requires <see cref="WriteScope"/> as well.</summary>
    public const string ImportScope = "mcp:budget:import";

    /// <summary>Every scope Budget tools use, for policy registration and resource metadata.</summary>
    public static IReadOnlyList<string> Scopes { get; } = [ReadScope, WriteScope, ImportScope];

    /// <summary>Registers Budget's tools on the host's MCP server.</summary>
    /// <param name="builder">The host's MCP server builder.</param>
    /// <returns><paramref name="builder"/> for chaining.</returns>
    public static IMcpServerBuilder AddBudgetMcpTools(this IMcpServerBuilder builder)
    {
        ArgumentNullException.ThrowIfNull(builder);

        builder.Services.AddScoped<IToolLossReader, BudgetLossReader>();

        return builder
            .WithTools<BudgetContextTools>()
            .WithTools<ExpenseTools>()
            .WithTools<ExpenseWriteTools>()
            .WithTools<AccountWriteTools>()
            .WithTools<SettlementTools>()
            .WithTools<SettlementWriteTools>()
            .WithTools<StatementImportTools>();
    }
}
