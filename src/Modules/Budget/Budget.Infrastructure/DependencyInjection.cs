namespace Budget.Infrastructure;

using Budget.Application;
using Budget.Application.Common;
using Budget.Application.Persistence;
using Budget.Domain.Abstractions;
using Budget.Infrastructure.Persistence;
using Budget.Infrastructure.Persistence.Repositories;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Shared.Infrastructure.Cqrs.Extensions;
using Shared.Infrastructure.Messaging.Ef.Extensions;
using Shared.Infrastructure.Persistence.Extensions;

/// <summary>
/// Wires the Budget persistence, handlers and outbox. Called through <c>AddBudgetModule</c>;
/// never directly by the host.
/// </summary>
public static partial class InfrastructureDependencyInjection
{
    /// <summary>Registers the module's <c>DbContext</c>, repositories, module-scoped unit of work, CQRS handlers and outbox.</summary>
    /// <param name="services">The host service collection.</param>
    /// <param name="configuration">Provides the <c>Budget</c> connection string.</param>
    /// <returns><paramref name="services"/> for chaining.</returns>
    public static IServiceCollection AddBudgetInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        services.AddDomainEventDispatcher();

        services.AddDbContext<BudgetDbContext>((sp, options) =>
            options
                .UseNpgsql(configuration.GetConnectionString("Budget"))
                .AddInterceptors(sp.GetServices<ISaveChangesInterceptor>()));

        // /health/ready fails while the module cannot reach its database.
        services.AddHealthChecks().AddDbContextCheck<BudgetDbContext>("budget-db", tags: ["ready"]);

        // Registered per repository convention; Budget publishes no integration events yet.
        services.AddOutbox<BudgetDbContext>(configuration);

        // Module-scoped unit of work + read context — never the global IUnitOfWork
        // (owned by the first Style-1 module). See docs/rules/backend-module-structure.md.
        services.AddScoped<IBudgetUnitOfWork>(sp => sp.GetRequiredService<BudgetDbContext>());
        services.AddScoped<IBudgetReadDbContext>(sp => sp.GetRequiredService<BudgetDbContext>());

        services.AddScoped<IBudgetRepository, BudgetRepository>();
        services.AddScoped<IBudgetAccountRepository, BudgetAccountRepository>();
        services.AddScoped<IExpenseRepository, ExpenseRepository>();
        services.AddScoped<IIncomeRepository, IncomeRepository>();
        services.AddScoped<IRecurringExpenseRepository, RecurringExpenseRepository>();
        services.AddScoped<IMonthlyLimitRepository, MonthlyLimitRepository>();
        services.AddScoped<IMonthlyPlanRepository, MonthlyPlanRepository>();
        services.AddScoped<ICategoryRuleRepository, CategoryRuleRepository>();
        services.AddScoped<IBudgetCategoryRepository, BudgetCategoryRepository>();
        services.AddScoped<ISettlementRepository, SettlementRepository>();
        services.AddScoped<BudgetAccessService>();
        services.AddScoped<CategoryMutationSupport>();
        services.AddScoped<RecurringMutationSupport>();

        services.AddCqrsHandlers(AssemblyReference.Assembly);

        return services;
    }

    /// <summary>
    /// Applies pending EF Core migrations to the Budget database. Called by the host at startup in
    /// Development and by the <c>migrate</c> command; failures are logged, not thrown, so a missing
    /// database does not stop the dev host.
    /// </summary>
    /// <param name="serviceProvider">The built host provider; a scope is created from it.</param>
    /// <param name="logger">Receives the outcome.</param>
    /// <param name="ct">Cancels the migration; cancellation propagates instead of being logged as a failure.</param>
    /// <returns><see langword="false"/> when the migration failed.</returns>
    public static async Task<bool> MigrateBudgetDatabaseAsync(
        this IServiceProvider serviceProvider,
        ILogger logger,
        CancellationToken ct)
    {
        using var scope = serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<BudgetDbContext>();
        try
        {
            await dbContext.Database.MigrateAsync(ct);
            LogMigrationsApplied(logger);
            return true;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            LogMigrationsFailed(logger, ex);
            return false;
        }
    }

    [LoggerMessage(EventId = 0, Level = LogLevel.Information, Message = "Budget database migrations applied successfully")]
    private static partial void LogMigrationsApplied(ILogger logger);

    [LoggerMessage(EventId = 0, Level = LogLevel.Error, Message = "An error occurred while applying Budget database migrations")]
    private static partial void LogMigrationsFailed(ILogger logger, Exception exception);
}
