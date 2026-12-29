namespace DietPlanner.Infrastructure;

using System.Net;
using Amazon;
using Amazon.S3;
using DietPlanner.Application;
using DietPlanner.Application.Households;
using DietPlanner.Application.Images;
using DietPlanner.Application.ImportPlanning;
using DietPlanner.Application.Nutrition;
using DietPlanner.Application.OperationReceipts;
using DietPlanner.Application.Persistence;
using DietPlanner.Application.Shopping;
using DietPlanner.Application.Storage;
using DietPlanner.Application.Workers;
using DietPlanner.Domain.Repositories;
using DietPlanner.Domain.Services;
using DietPlanner.Infrastructure.Images;
using DietPlanner.Infrastructure.Persistence;
using DietPlanner.Infrastructure.Persistence.Repositories;
using DietPlanner.Infrastructure.Storage;
using DietPlanner.Infrastructure.Workers;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Shared.Abstractions.Core.Domain;
using Shared.Infrastructure.Cqrs.Extensions;
using Shared.Infrastructure.Messaging.Ef.Extensions;
using Shared.Infrastructure.Messaging.Extensions;
using Shared.Infrastructure.Persistence.Extensions;

/// <summary>
/// Wires the Diet Planner persistence, handlers, outbox, integration-event consumers and background
/// jobs. Called through <c>AddDietPlannerModule</c>; never directly by the host.
/// </summary>
public static partial class InfrastructureDependencyInjection
{
    /// <summary>Registers the module's <c>DbContext</c>, repositories, unit of work, CQRS handlers, outbox/inbox and reminder jobs.</summary>
    /// <param name="services">The host service collection.</param>
    /// <param name="configuration">Provides the <c>DietPlanner</c> connection string and worker options.</param>
    /// <returns><paramref name="services"/> for chaining.</returns>
    public static IServiceCollection AddDietPlannerInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        services.AddDomainEventDispatcher();

        services.AddDbContext<DietPlannerDbContext>((sp, options) =>
            options
                .UseNpgsql(configuration.GetConnectionString("DietPlanner"))
                .AddInterceptors(sp.GetServices<ISaveChangesInterceptor>()));

        // /health/ready fails while the module cannot reach its database.
        services.AddHealthChecks().AddDbContextCheck<DietPlannerDbContext>("diet-planner-db", tags: ["ready"]);

        services.AddOutbox<DietPlannerDbContext>(configuration);

        services.AddScoped<IProductRepository, ProductRepository>();
        services.AddScoped<IRecipeRepository, RecipeRepository>();
        services.AddScoped<IMealEntryRepository, MealEntryRepository>();
        services.AddScoped<IUserGoalRepository, UserGoalRepository>();
        services.AddScoped<IMealScheduleConfigRepository, MealScheduleConfigRepository>();
        services.AddScoped<IUserProfileRepository, UserProfileRepository>();
        services.AddScoped<IDietReminderSettingsRepository, DietReminderSettingsRepository>();
        services.AddScoped<IHydrationConfigRepository, HydrationConfigRepository>();
        services.AddScoped<IWaterIntakeRepository, WaterIntakeRepository>();
        services.AddScoped<IWeightEntryRepository, WeightEntryRepository>();
        services.AddScoped<IUnitOfWork>(sp => sp.GetRequiredService<DietPlannerDbContext>());
        services.AddScoped<IDietPlannerReadDbContext>(sp => sp.GetRequiredService<DietPlannerDbContext>());
        services.AddScoped<INutritionCalculator, NutritionCalculator>();
        services.AddScoped<IMealNutritionService, MealNutritionService>();
        services.AddScoped<EatenNutritionBackfill>();
        services.AddScoped<HouseholdRosterProvider>();
        services.AddScoped<ShoppingNeeds>();
        services.AddScoped<ImportPlanResolver>();
        services.AddScoped<ImportPlanWriter>();
        services.AddScoped<ImportPreviewBuilder>();
        services.AddScoped<IRecipeImageProcessor, RecipeImageProcessor>();
        services.AddScoped<IRecipeImagePersistence, RecipeImagePersistence>();
        services.AddScoped<RecipeImageCleanup>();
        services.AddWorker<RecipeImageCleanupWorker>(configuration);

        services.AddCqrsHandlers(AssemblyReference.Assembly);

        // Meal-reminder ledger + read-side
        services.AddScoped<ISentMealReminderRepository, SentMealReminderRepository>();
        services.AddScoped<IShoppingCheckRepository, ShoppingCheckRepository>();
        services.AddScoped<IOperationReceiptRepository, OperationReceiptRepository>();
        services.AddScoped<OperationReplay>();
        services.AddScoped<IMealReminderCandidateQueries, MealReminderCandidateQueries>();

        // Water-reminder ledger + read-side
        services.AddScoped<IWaterReminderStateRepository, WaterReminderStateRepository>();
        services.AddScoped<IWaterReminderCandidateQueries, WaterReminderCandidateQueries>();

        // Weekly-summary ledger + read-side
        services.AddScoped<IWeeklySummaryStateRepository, WeeklySummaryStateRepository>();
        services.AddScoped<IWeeklySummaryCandidateQueries, WeeklySummaryCandidateQueries>();

        // Meals planned for another person, waiting for their message
        services.AddScoped<IPlannedMealNoticeRepository, PlannedMealNoticeRepository>();

        // Diet reminder jobs (registered as IDietReminderJob; resolved per tick)
        services.AddScoped<IDietReminderJob, MealReminderJob>();
        services.AddScoped<IDietReminderJob, WaterReminderJob>();
        services.AddScoped<IDietReminderJob, WeeklySummaryJob>();
        services.AddScoped<IDietReminderJob, PlannedMealsJob>();

        // Tick service options + hosted service
        services.AddOptions<DietReminderTickServiceOptions>()
            .BindConfiguration(DietReminderTickServiceOptions.SectionName)
            .Validate(o => TimeZoneInfo.TryFindSystemTimeZoneById(o.TimeZoneId, out _), "TimeZoneId is not a known time zone.")
            .ValidateOnStart();
        services.AddWorker<DietReminderTickService>(configuration);

        services.AddOptions<ImageStorageOptions>()
            .BindConfiguration(ImageStorageOptions.SectionName)
            .Validate(o => !o.Enabled || !string.IsNullOrWhiteSpace(o.Region), "Region must be nonempty when image storage is enabled.")
            .Validate(o => !o.Enabled || IsValidImageStorageBucket(o.Bucket), "Bucket must be a DNS-style name of 3-63 lowercase letters, digits, dots or hyphens, without empty labels or an IP address.")
            .Validate<IHostEnvironment>((o, environment) => !o.Enabled || IsValidImageStorageEndpoint(o.Endpoint, environment),
                "Endpoint must be an absolute HTTP(S) origin without credentials, query, fragment or a non-root path; HTTPS is required outside Development/Testing.")
            .ValidateOnStart();

        services.AddSingleton<IImageObjectStorage>(sp =>
        {
            IOptions<ImageStorageOptions> options = sp.GetRequiredService<IOptions<ImageStorageOptions>>();
            return options.Value.Enabled
                ? new S3ImageObjectStorage(sp.GetRequiredKeyedService<IAmazonS3>(typeof(S3ImageObjectStorage)), options)
                : new UnavailableImageObjectStorage();
        });
        // Degraded, not unhealthy: only image upload and display need the bucket.
        services.AddHealthChecks().AddCheck<ImageStorageHealthCheck>(
            "image-storage", HealthStatus.Degraded, ["ready"], TimeSpan.FromSeconds(3));
        services.AddKeyedSingleton<IAmazonS3>(typeof(S3ImageObjectStorage), (sp, _) =>
        {
            ImageStorageOptions options = sp.GetRequiredService<IOptions<ImageStorageOptions>>().Value;
            var clientConfig = new AmazonS3Config
            {
                ForcePathStyle = options.ForcePathStyle,
                MaxErrorRetry = 2,
                DisableLogging = true,
            };
            if (string.IsNullOrWhiteSpace(options.Endpoint))
            {
                clientConfig.RegionEndpoint = RegionEndpoint.GetBySystemName(options.Region);
            }
            else
            {
                clientConfig.ServiceURL = options.Endpoint;
                clientConfig.AuthenticationRegion = options.Region;
            }

            return new AmazonS3Client(clientConfig);
        });

        return services;
    }

    private static bool IsValidImageStorageBucket(string? bucket)
        => bucket is { Length: >= 3 and <= 63 }
            && !(bucket.Contains('.') && IPAddress.TryParse(bucket, out _))
            && bucket.Split('.').All(label => label.Length > 0
                && char.IsAsciiLetterOrDigit(label[0]) && char.IsAsciiLetterOrDigit(label[^1])
                && label.All(c => c is >= 'a' and <= 'z' or >= '0' and <= '9' or '-'));

    private static bool IsValidImageStorageEndpoint(string? endpoint, IHostEnvironment environment)
        => string.IsNullOrWhiteSpace(endpoint)
            || (Uri.TryCreate(endpoint, UriKind.Absolute, out Uri? uri)
                && uri.Scheme is "http" or "https"
                && uri.UserInfo.Length == 0 && uri.Query.Length == 0 && uri.Fragment.Length == 0
                && uri.AbsolutePath == "/"
                && (uri.Scheme == "https" || environment.IsDevelopment() || environment.IsEnvironment("Testing")));

    /// <summary>
    /// Applies pending EF Core migrations to the Diet Planner database, then fills in the figures of eaten meals
    /// that have none (<c>EatenNutritionBackfill</c>). Called by the host at startup in
    /// Development and by the <c>migrate</c> command; failures are logged, not thrown, so a missing
    /// database does not stop the dev host.
    /// </summary>
    /// <param name="serviceProvider">The built host provider; a scope is created from it.</param>
    /// <param name="logger">Receives the outcome.</param>
    /// <param name="ct">Cancels the migration; cancellation propagates instead of being logged as a failure.</param>
    /// <returns><see langword="false"/> when the migration failed.</returns>
    public static async Task<bool> MigrateDietPlannerDatabaseAsync(
        this IServiceProvider serviceProvider,
        ILogger logger,
        CancellationToken ct)
    {
        using var scope = serviceProvider.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<DietPlannerDbContext>();
        try
        {
            await dbContext.Database.MigrateAsync(ct);
            await scope.ServiceProvider.GetRequiredService<EatenNutritionBackfill>().RunAsync(ct);
            LogMigrationsApplied(logger);
            return true;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            LogMigrationsFailed(logger, ex);
            return false;
        }
    }

    [LoggerMessage(EventId = 0, Level = LogLevel.Information, Message = "DietPlanner database migrations applied successfully")]
    private static partial void LogMigrationsApplied(ILogger logger);

    [LoggerMessage(EventId = 0, Level = LogLevel.Error, Message = "An error occurred while applying DietPlanner database migrations")]
    private static partial void LogMigrationsFailed(ILogger logger, Exception exception);
}
