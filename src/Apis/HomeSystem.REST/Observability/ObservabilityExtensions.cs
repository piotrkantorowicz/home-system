namespace HomeSystem.REST.Observability;

using System.Diagnostics.Metrics;
using System.Reflection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Npgsql;
using OpenTelemetry;
using OpenTelemetry.Logs;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;
using Shared.Abstractions.Core.Telemetry;
using Shared.Infrastructure.Messaging.Telemetry;

/// <summary>
/// OpenTelemetry traces, metrics and logs for the host. The pipeline is always built; the OTLP exporter is added
/// only when <c>OTEL_EXPORTER_OTLP_ENDPOINT</c> is set, so dev, tests and CI export nothing. Conventions:
/// docs/rules/backend-observability.md.
/// </summary>
public static class ObservabilityExtensions
{
    /// <summary>The <c>service.name</c> resource attribute.</summary>
    public const string ServiceName = "home-system-api";

    /// <summary>
    /// Every HomeSystem <see cref="System.Diagnostics.ActivitySource"/> and <see cref="System.Diagnostics.Metrics.Meter"/>
    /// is named <c>HomeSystem.&lt;Area&gt;</c>; the wildcard picks up each one a later slice adds.
    /// </summary>
    public const string HomeSystemNames = "HomeSystem.*";

    /// <summary>The standard variable that switches export on.</summary>
    public const string OtlpEndpointVariable = "OTEL_EXPORTER_OTLP_ENDPOINT";

    private const string DeploymentEnvironmentAttribute = "deployment.environment.name";
    private const string RuntimeMeter = "System.Runtime";
    private const string HostingDiagnosticsCategory = "Microsoft.AspNetCore.Hosting.Diagnostics";
    private const string UrlQueryAttribute = "url.query";

    /// <summary>
    /// The bounds ASP.NET Core advises for <c>http.server.request.duration</c>: 5 ms to 10 s. Without them a histogram
    /// in seconds gets the SDK default (0, 5, 10 … 10000), which is meant for milliseconds, so every call lands in the
    /// first bucket and p95 reads about 4.75 s.
    /// </summary>
    private static readonly double[] SecondsBuckets = [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10];

    /// <summary>Registers tracing, metrics and logging, plus the OTLP exporter when an endpoint is configured.</summary>
    /// <param name="builder">The host builder.</param>
    /// <returns>The same builder.</returns>
    public static IHostApplicationBuilder AddHomeSystemObservability(this IHostApplicationBuilder builder)
    {
        string? version = typeof(ObservabilityExtensions).Assembly
            .GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion;

        // The one registration every worker's tick telemetry resolves to.
        builder.Services.TryAddSingleton<IWorkerTelemetry, WorkerTelemetry>();

        var telemetry = builder.Services.AddOpenTelemetry()
            .ConfigureResource(resource => resource
                .AddService(ServiceName, serviceVersion: version)
                .AddAttributes([new(DeploymentEnvironmentAttribute, builder.Environment.EnvironmentName)]))
            .WithTracing(tracing => tracing
                .AddSource(HomeSystemNames)
                .AddAspNetCoreInstrumentation(options =>
                {
                    options.Filter = context => IsTraced(context.Request.Path);
                    // Query strings can carry tokens and search terms; the route template is enough.
                    options.EnrichWithHttpRequest = (activity, _) => activity.SetTag(UrlQueryAttribute, null);
                })
                // Outgoing url.full comes from the .NET runtime, which replaces the whole query with "?*" by default.
                .AddHttpClientInstrumentation()
                // Npgsql records the SQL text with $n placeholders, never parameter values. EF Core and Dapper both go
                // through it, so this is the DB span for every module.
                .AddNpgsql())
            .WithMetrics(metrics => metrics
                .AddMeter(HomeSystemNames)
                .AddMeter(RuntimeMeter)
                .AddAspNetCoreInstrumentation()
                .AddHttpClientInstrumentation()
                .AddNpgsqlInstrumentation()
                .AddView(SecondsHistogramView))
            .WithLogging();

        // The hosting "Request starting ..." record carries {QueryString}; keep it out of OTLP, like url.query on spans.
        builder.Logging.AddFilter<OpenTelemetryLoggerProvider>(HostingDiagnosticsCategory, LogLevel.Warning);

        if (!string.IsNullOrWhiteSpace(builder.Configuration[OtlpEndpointVariable]))
        {
            telemetry.UseOtlpExporter();
        }

        return builder;
    }

    /// <summary>Bucket bounds for every HomeSystem histogram measured in seconds; other instruments keep their own.</summary>
    /// <param name="instrument">The instrument the SDK is about to aggregate.</param>
    /// <returns>Seconds buckets, or <see langword="null"/> to leave the instrument as it is.</returns>
    public static MetricStreamConfiguration? SecondsHistogramView(Instrument instrument)
        => instrument is Histogram<double> && instrument.Unit == "s"
           && instrument.Meter.Name.StartsWith("HomeSystem.", StringComparison.Ordinal)
            ? new ExplicitBucketHistogramConfiguration { Boundaries = SecondsBuckets }
            : null;

    private static bool IsTraced(PathString path)
        => !path.StartsWithSegments("/health") && !path.StartsWithSegments("/openapi");
}
