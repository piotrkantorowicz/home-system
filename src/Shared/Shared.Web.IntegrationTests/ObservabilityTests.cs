namespace Shared.Web.IntegrationTests;

using System.Diagnostics;
using System.Diagnostics.Metrics;
using HomeSystem.REST.Observability;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using OpenTelemetry.Metrics;
using Shared.Abstractions.Core.Telemetry;
using Shared.Infrastructure.Messaging.Telemetry;
using Shared.Web.IntegrationTests.Infrastructure;

/// <summary>
/// The host's OpenTelemetry wiring: a request yields a server span named by its route with a child Npgsql span,
/// probes are not traced, logs carry the trace ID, nothing user-supplied reaches a tag, and the OTLP exporter is
/// registered only when <c>OTEL_EXPORTER_OTLP_ENDPOINT</c> is set.
/// </summary>
public sealed class ObservabilityTests(ObservabilityDatabaseFixture database) : IClassFixture<ObservabilityDatabaseFixture>
{
    private const string Route = "/items/{id}";
    private const string QueryValue = "query-value-must-not-leak";

    /// <summary>The server span carries the route template; the DB span is its child; neither leaks input.</summary>
    [Fact]
    public async Task Request_WithQueryString_ProducesRouteSpanWithChildDbSpanAndNoUserInput()
    {
        await using var host = await ObservabilityHost.StartAsync(database.ConnectionString, TestContext.Current.CancellationToken);
        using var client = host.CreateClient();

        using var response = await client.GetAsync($"/items/7?search={QueryValue}", TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();

        var server = host.WaitForSpan(IsItemsServerSpan);
        server.DisplayName.ShouldBe($"GET {Route}");
        server.GetTagItem("url.query").ShouldBeNull();

        var db = host.WaitForSpan(span => span.Source.Name == "Npgsql" && span.ParentSpanId == server.SpanId);
        db.TraceId.ShouldBe(server.TraceId);

        foreach (var span in new[] { server, db })
        {
            span.TagObjects.ShouldNotContain(tag => Leaks(tag.Value));
        }
    }

    /// <summary>A command dispatched by an endpoint is a child of the request's server span.</summary>
    [Fact]
    public async Task Command_DispatchedInRequest_IsChildOfServerSpan()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var host = await ObservabilityHost.StartAsync(database.ConnectionString, ct);
        using var client = host.CreateClient();

        using var response = await client.PostAsync("/commands/ping", content: null, ct);
        response.EnsureSuccessStatusCode();

        var server = host.WaitForSpan(span => span.Kind == ActivityKind.Server && span.DisplayName == "POST /commands/ping");
        var dispatch = host.WaitForSpan(span => span.Source.Name == "HomeSystem.Cqrs" && span.DisplayName == nameof(PingCommand));
        dispatch.ParentSpanId.ShouldBe(server.SpanId);
        dispatch.TraceId.ShouldBe(server.TraceId);
    }

    /// <summary>Probes are filtered out before a span starts.</summary>
    [Fact]
    public async Task HealthProbe_ProducesNoSpan()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var host = await ObservabilityHost.StartAsync(database.ConnectionString, TestContext.Current.CancellationToken);
        using var client = host.CreateClient();

        using var probe = await client.GetAsync("/health/live", ct);
        probe.EnsureSuccessStatusCode();
        // A traced request after the probe: once its span is in, the probe's would be too.
        using var request = await client.GetAsync("/items/1", ct);
        request.EnsureSuccessStatusCode();
        host.WaitForSpan(IsItemsServerSpan);

        host.Spans.ShouldNotContain(span => span.GetTagItem("url.path") as string == "/health/live");
    }

    /// <summary>A log record written while handling a request is stamped with that request's trace.</summary>
    [Fact]
    public async Task Log_WrittenInsideRequest_CarriesItsTraceId()
    {
        await using var host = await ObservabilityHost.StartAsync(database.ConnectionString, TestContext.Current.CancellationToken);
        using var client = host.CreateClient();

        using var response = await client.GetAsync("/items/3", TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();

        var server = host.WaitForSpan(IsItemsServerSpan);
        host.Logs.ShouldContain(log => log.Category == ObservabilityHost.LogCategory && log.TraceId == server.TraceId);
    }

    /// <summary>The hosting "Request starting" record carries the query string, so it must not reach the log exporter.</summary>
    [Fact]
    public async Task Log_ForRequestWithQueryString_DoesNotExportTheQueryString()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var host = await ObservabilityHost.StartAsync(database.ConnectionString, ct);
        using var client = host.CreateClient();

        using var response = await client.GetAsync($"/items/4?search={QueryValue}", ct);
        response.EnsureSuccessStatusCode();

        var server = host.WaitForSpan(IsItemsServerSpan);
        // The app's own record from the same request is exported, so the processor is live.
        host.Logs.ShouldContain(log => log.Category == ObservabilityHost.LogCategory && log.TraceId == server.TraceId);
        host.Logs.ShouldNotContain(log => log.Text.Contains(QueryValue, StringComparison.Ordinal));
    }

    /// <summary>Without an endpoint nothing is exported; with one, the OTLP exporter is registered.</summary>
    /// <param name="endpoint">The <c>OTEL_EXPORTER_OTLP_ENDPOINT</c> value.</param>
    /// <param name="exported">Whether an OTLP exporter is expected.</param>
    [Theory]
    [InlineData("", false)]
    [InlineData("http://localhost:4317", true)]
    public void Exporter_IsRegisteredOnlyWhenTheEndpointIsSet(string endpoint, bool exported)
    {
        var builder = WebApplication.CreateBuilder();
        // Set explicitly, so an endpoint in the developer's shell does not leak into the "unset" case.
        builder.Configuration[ObservabilityExtensions.OtlpEndpointVariable] = endpoint;

        builder.AddHomeSystemObservability();

        builder.Services
            .Any(descriptor => (descriptor.ImplementationType ?? descriptor.ServiceType).FullName?.Contains("Otlp", StringComparison.Ordinal) == true)
            .ShouldBe(exported);
    }

    /// <summary>The host registers worker telemetry once, so modules need not.</summary>
    [Fact]
    public void Host_RegistersWorkerTelemetryOnce()
    {
        var builder = WebApplication.CreateBuilder();
        builder.Configuration[ObservabilityExtensions.OtlpEndpointVariable] = string.Empty;

        builder.AddHomeSystemObservability();

        builder.Services.Count(d => d.ServiceType == typeof(IWorkerTelemetry)).ShouldBe(1);
        using var provider = builder.Services.BuildServiceProvider();
        provider.GetRequiredService<IWorkerTelemetry>().ShouldBeOfType<WorkerTelemetry>();
    }

    /// <summary>
    /// HomeSystem histograms in seconds get second-scale buckets; the SDK default (0, 5, 10 …) is for milliseconds and
    /// put every call in the first bucket. Other meters and units keep their own.
    /// </summary>
    /// <param name="meterName">The instrument's meter.</param>
    /// <param name="unit">The instrument's unit.</param>
    /// <param name="overridden">Whether the view sets buckets.</param>
    [Theory]
    [InlineData("HomeSystem.Cqrs", "s", true)]
    [InlineData("HomeSystem.Cqrs", "ms", false)]
    [InlineData("Microsoft.AspNetCore.Hosting", "s", false)]
    public void SecondsHistogramView_SetsSecondScaleBucketsOnHomeSystemHistograms(string meterName, string unit, bool overridden)
    {
        using var meter = new Meter(meterName);
        var histogram = meter.CreateHistogram<double>("test.duration", unit);

        var config = ObservabilityExtensions.SecondsHistogramView(histogram);

        if (!overridden)
        {
            config.ShouldBeNull();
            return;
        }

        var buckets = config.ShouldBeOfType<ExplicitBucketHistogramConfiguration>().Boundaries.ShouldNotBeNull();
        buckets[0].ShouldBe(0.005);
        buckets[^1].ShouldBe(10);
    }

    private static bool IsItemsServerSpan(Activity span)
        => span.Kind == ActivityKind.Server && span.GetTagItem("http.route") as string == Route;

    private static bool Leaks(object? value)
        => value?.ToString() is { } text
           && (text.Contains(QueryValue, StringComparison.Ordinal)
               || text.Contains(ObservabilityHost.ParameterValue, StringComparison.Ordinal));
}
