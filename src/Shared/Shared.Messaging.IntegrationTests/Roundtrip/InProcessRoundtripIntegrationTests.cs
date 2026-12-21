namespace Shared.Messaging.IntegrationTests.Roundtrip;

using System.Diagnostics;
using System.Diagnostics.Metrics;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using Shared.Abstractions.Core.Telemetry;
using Shared.Abstractions.Messaging;
using Shared.Infrastructure.Messaging.Ef.Extensions;
using Shared.Infrastructure.Messaging.Extensions;
using Shared.Infrastructure.Messaging.Outbox;
using Shared.Infrastructure.Messaging.Telemetry;
using Shared.Messaging.IntegrationTests.Fixtures;
using Shouldly;
using Xunit;

/// <summary>Integration tests for <c>InProcessRoundtrip</c> against a real PostgreSQL container.</summary>
[Collection(nameof(PostgresCollectionDefinition))]
public sealed class InProcessRoundtripIntegrationTests : IAsyncLifetime
{
    private static readonly FakeTimeProvider Clock = new(new DateTimeOffset(2026, 9, 12, 10, 0, 0, TimeSpan.Zero));

    private readonly PostgresContainerFixture _fixture;
    private ServiceProvider _sp = default!;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public InProcessRoundtripIntegrationTests(PostgresContainerFixture fixture) => _fixture = fixture;

    /// <summary>Integration event pushed through outbox → worker → transport → inbox in the round-trip test.</summary>
    /// <param name="EventId">Unique identity of the event.</param>
    /// <param name="OccurredAt">When it was published, UTC.</param>
    /// <param name="Greeting">Payload asserted on the receiving side.</param>
    public sealed record HelloIntegrationEvent(Guid EventId, DateTime OccurredAt, string Greeting)
        : IIntegrationEvent;

    /// <summary>Singleton sink the handler appends to, so the test can observe deliveries.</summary>
    public sealed class HelloReceiver
    {
        /// <summary>Every event the handler was invoked with, in order.</summary>
        public List<HelloIntegrationEvent> Received { get; } = new();
    }

    /// <summary>Consumer that records each delivery in <see cref="HelloReceiver"/>.</summary>
    public sealed class HelloHandler : IIntegrationEventHandler<HelloIntegrationEvent>
    {
        private readonly HelloReceiver _receiver;

        /// <summary>Creates the handler.</summary>
        /// <param name="receiver">The shared sink to record into.</param>
        public HelloHandler(HelloReceiver receiver) => _receiver = receiver;

        /// <inheritdoc />
        public Task HandleAsync(HelloIntegrationEvent @event, CancellationToken ct = default)
        {
            if (@event.Greeting == "boom") throw new InvalidOperationException("boom");
            _receiver.Received.Add(@event);
            return Task.CompletedTask;
        }
    }

    /// <summary>Builds a service provider with the full in-process messaging stack against a fresh schema.</summary>
    public async ValueTask InitializeAsync()
    {
        var services = new ServiceCollection();

        services.AddDbContext<MessagingTestDbContext>(o => o.UseNpgsql(_fixture.ConnectionString));
        services.AddIntegrationEventBus().UseInProcessTransport();
        services.AddOutbox<MessagingTestDbContext>(new ConfigurationBuilder().Build());

        services.AddSingleton<HelloReceiver>();
        services.AddSingleton<IWorkerTelemetry, WorkerTelemetry>();
        services.AddIntegrationEventConsumer<HelloIntegrationEvent, HelloHandler, MessagingTestDbContext>();

        services.AddLogging();
        services.AddSingleton<TimeProvider>(Clock);

        _sp = services.BuildServiceProvider();

        using var scope = _sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<MessagingTestDbContext>();
        await db.Database.EnsureDeletedAsync();
        await db.Database.EnsureCreatedAsync();
    }

    /// <summary>Disposes the service provider and its <c>DbContext</c>.</summary>
    public async ValueTask DisposeAsync() => await _sp.DisposeAsync();

    /// <summary><c>Publish</c> then run once and handler receives event.</summary>
    [Fact]
    public async Task Publish_ThenRunOnce_HandlerReceivesEvent()
    {
        await using (var scope = _sp.CreateAsyncScope())
        {
            var bus = scope.ServiceProvider.GetRequiredService<IIntegrationEventBus>();
            var db = scope.ServiceProvider.GetRequiredService<MessagingTestDbContext>();

            await bus.PublishAsync(new HelloIntegrationEvent(Guid.NewGuid(), Clock.GetUtcNow().UtcDateTime, "hi"), TestContext.Current.CancellationToken);
            await db.SaveChangesAsync(TestContext.Current.CancellationToken);
        }

        var worker = new OutboxWorker<MessagingTestDbContext>(
            _sp.GetRequiredService<IServiceScopeFactory>(),
            Options.Create(new OutboxWorkerOptions()),
            NullLogger<OutboxWorker<MessagingTestDbContext>>.Instance,
            Clock,
            new WorkerTelemetry(new ServiceCollection().AddMetrics().BuildServiceProvider().GetRequiredService<IMeterFactory>()),
            _sp.GetRequiredService<MessagingMetrics>());

        await worker.RunOnceAsync(TestContext.Current.CancellationToken);

        var receiver = _sp.GetRequiredService<HelloReceiver>();
        receiver.Received.Count.ShouldBe(1);
        receiver.Received[0].Greeting.ShouldBe("hi");
    }

    /// <summary>Same event id twice: <c>Publish</c> handler only receives once.</summary>
    [Fact]
    public async Task Publish_SameEventIdTwice_HandlerOnlyReceivesOnce()
    {
        var eventId = Guid.NewGuid();

        async Task PublishAsync()
        {
            await using var scope = _sp.CreateAsyncScope();
            var bus = scope.ServiceProvider.GetRequiredService<IIntegrationEventBus>();
            var db = scope.ServiceProvider.GetRequiredService<MessagingTestDbContext>();
            await bus.PublishAsync(new HelloIntegrationEvent(eventId, Clock.GetUtcNow().UtcDateTime, "hi"), default);
            await db.SaveChangesAsync();
        }

        await PublishAsync();
        await PublishAsync();

        var worker = new OutboxWorker<MessagingTestDbContext>(
            _sp.GetRequiredService<IServiceScopeFactory>(),
            Options.Create(new OutboxWorkerOptions()),
            NullLogger<OutboxWorker<MessagingTestDbContext>>.Instance,
            Clock,
            new WorkerTelemetry(new ServiceCollection().AddMetrics().BuildServiceProvider().GetRequiredService<IMeterFactory>()),
            _sp.GetRequiredService<MessagingMetrics>());
        await worker.RunOnceAsync(TestContext.Current.CancellationToken);

        var receiver = _sp.GetRequiredService<HelloReceiver>();
        receiver.Received.Count.ShouldBe(1);
    }

    private OutboxWorker<MessagingTestDbContext> Worker() => new(
        _sp.GetRequiredService<IServiceScopeFactory>(),
        Options.Create(new OutboxWorkerOptions()),
        NullLogger<OutboxWorker<MessagingTestDbContext>>.Instance,
        Clock,
        _sp.GetRequiredService<IWorkerTelemetry>(),
        _sp.GetRequiredService<MessagingMetrics>());

    private MetricCollector<T> Collect<T>(string instrument) where T : struct
        => new(_sp.GetRequiredService<IMeterFactory>(), MessagingMetrics.MeterName, instrument);

    private async Task PublishAsync(Guid eventId, string greeting)
    {
        await using var scope = _sp.CreateAsyncScope();
        var bus = scope.ServiceProvider.GetRequiredService<IIntegrationEventBus>();
        var db = scope.ServiceProvider.GetRequiredService<MessagingTestDbContext>();
        await bus.PublishAsync(new HelloIntegrationEvent(eventId, Clock.GetUtcNow().UtcDateTime, greeting), default);
        await db.SaveChangesAsync();
    }

    /// <summary>Publishing then handling records the publish duration and an inbox duration with outcome handled; a redelivery records duplicate.</summary>
    [Fact]
    public async Task Roundtrip_RecordsPublishAndInboxDurations()
    {
        using var publish = Collect<double>("homesystem.outbox.publish.duration");
        using var inbox = Collect<double>("homesystem.inbox.handle.duration");
        var eventId = Guid.NewGuid();
        await PublishAsync(eventId, "hi");
        await PublishAsync(eventId, "hi");

        await Worker().RunOnceAsync(TestContext.Current.CancellationToken);

        publish.GetMeasurementSnapshot().Select(x => (string?)x.Tags["outcome"]).ShouldBe(["published", "published"]);
        publish.LastMeasurement!.Tags["homesystem.event.type"].ShouldBe(nameof(HelloIntegrationEvent));
        inbox.GetMeasurementSnapshot().Select(x => (string?)x.Tags["outcome"]).ShouldBe(["handled", "duplicate"]);
        inbox.LastMeasurement!.Tags["homesystem.handler.type"].ShouldBe(nameof(HelloHandler));
    }

    /// <summary>Unpublished messages show in the pending gauge; a failing handler records the error outcome.</summary>
    [Fact]
    public async Task FailingHandler_KeepsMessagesPendingAndRecordsError()
    {
        using var pending = Collect<long>("homesystem.outbox.pending");
        using var inbox = Collect<double>("homesystem.inbox.handle.duration");
        await PublishAsync(Guid.NewGuid(), "boom");
        await PublishAsync(Guid.NewGuid(), "boom");

        await Worker().RunOnceAsync(TestContext.Current.CancellationToken);

        pending.RecordObservableInstruments();
        pending.LastMeasurement!.Value.ShouldBe(2);
        inbox.GetMeasurementSnapshot().Select(x => (string?)x.Tags["outcome"]).ShouldBe(["error", "error"]);
    }

    private static ActivityListener Listen(List<Activity> stopped, params string[] sources)
    {
        var listener = new ActivityListener
        {
            ShouldListenTo = s => sources.Contains(s.Name),
            Sample = (ref ActivityCreationOptions<ActivityContext> _) => ActivitySamplingResult.AllDataAndRecorded,
            ActivityStopped = a => { lock (stopped) stopped.Add(a); },
        };
        ActivitySource.AddActivityListener(listener);
        return listener;
    }

    /// <summary>An event published inside a span is handled in a consumer span with the same TraceId, parented on the producer span and linked to the worker tick.</summary>
    [Fact]
    public async Task Publish_InsideSpan_ConsumerSpanSharesTraceIdAndLinksTick()
    {
        var stopped = new List<Activity>();
        using var testSource = new ActivitySource("Test.Request");
        using var listener = Listen(stopped, "Test.Request", MessagingTracing.SourceName, WorkerTelemetry.Name);

        string traceId;
        using (var request = testSource.StartActivity("request"))
        {
            traceId = request!.TraceId.ToString();
            await PublishAsync(Guid.NewGuid(), "hi");
        }

        await Worker().RunOnceAsync(TestContext.Current.CancellationToken);

        var producer = stopped.Single(a => a.Kind == ActivityKind.Producer);
        var tick = stopped.Single(a => a.Source.Name == WorkerTelemetry.Name);
        var consumer = stopped.Single(a => a.Kind == ActivityKind.Consumer);
        producer.TraceId.ToString().ShouldBe(traceId);
        consumer.TraceId.ToString().ShouldBe(traceId);
        consumer.ParentId.ShouldBe(producer.Id);
        consumer.Links.Single().Context.SpanId.ShouldBe(tick.SpanId);
        tick.GetTagItem("homesystem.outbox.batch_size").ShouldBe(1);
        tick.GetTagItem("homesystem.module").ShouldNotBeNull();
        consumer.GetTagItem("messaging.message.id").ShouldNotBeNull();
    }

    /// <summary>A message with no stored TraceParent is still handled, in a new root consumer span.</summary>
    [Fact]
    public async Task Publish_WithoutTraceParent_IsHandledInNewRootSpan()
    {
        await PublishAsync(Guid.NewGuid(), "hi"); // nothing listens yet -> no producer span -> null TraceParent

        var stopped = new List<Activity>();
        using var listener = Listen(stopped, MessagingTracing.SourceName, WorkerTelemetry.Name);
        await Worker().RunOnceAsync(TestContext.Current.CancellationToken);

        _sp.GetRequiredService<HelloReceiver>().Received.Count.ShouldBe(1);
        var consumer = stopped.Single(a => a.Kind == ActivityKind.Consumer);
        consumer.ParentId.ShouldBeNull();
        consumer.Links.Count().ShouldBe(1);
    }
}
