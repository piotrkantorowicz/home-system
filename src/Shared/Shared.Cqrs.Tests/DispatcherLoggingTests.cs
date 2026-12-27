namespace Shared.Cqrs.Tests;

using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using Shared.Abstractions.Core.Domain;
using Shared.Abstractions.Cqrs;
using Shared.Infrastructure.Cqrs.Extensions;

/// <summary>What the dispatcher chain logs when a command or query fails: expected outcomes stay quiet, faults are errors.</summary>
public sealed class DispatcherLoggingTests
{
    private sealed record FailCommand(string Kind) : ICommand;
    private sealed record FailCommandWithResult(string Kind) : ICommand<int>;
    private sealed record FailQuery(string Kind) : IQuery<int>;

    private sealed class Handlers :
        ICommandHandler<FailCommand>,
        ICommandHandler<FailCommandWithResult, int>,
        IQueryHandler<FailQuery, int>
    {
        public Task HandleAsync(FailCommand command, CancellationToken ct = default) => throw Failure(command.Kind);
        public Task<int> HandleAsync(FailCommandWithResult command, CancellationToken ct = default) => throw Failure(command.Kind);
        public Task<int> HandleAsync(FailQuery query, CancellationToken ct = default) => throw Failure(query.Kind);

        private static Exception Failure(string kind) => kind switch
        {
            "validation_error" => new CommandValidationException("x", [new ValidationError("Name", "private text")]),
            "not_found" => new NotFoundException("private text"),
            "forbidden" => new ForbiddenException("private text"),
            "conflict" => new ConflictException("private text"),
            "rejected" => new DomainException("private text"),
            "cancelled" => new OperationCanceledException("private text"),
            "unavailable" => new ServiceUnavailableException("private text"),
            _ => new InvalidOperationException("private text"),
        };
    }

    /// <summary>Every dispatch shape with every exception the API answers with a 4xx, plus client aborts.</summary>
    public static TheoryData<string, string> ExpectedFailures
        => new MatrixTheoryData<string, string>(
            ["command", "command with result", "query"],
            ["validation_error", "not_found", "forbidden", "conflict", "rejected", "cancelled"]);

    /// <summary>Every dispatch shape with a fault.</summary>
    public static TheoryData<string, string> Faults
        => new MatrixTheoryData<string, string>(["command", "command with result", "query"], ["unavailable", "bug"]);

    /// <summary>An expected failure is one Information record with its outcome, without the exception or its message.</summary>
    /// <param name="shape">Which dispatcher overload runs.</param>
    /// <param name="outcome">The failure, which is also the logged outcome.</param>
    [Theory]
    [MemberData(nameof(ExpectedFailures))]
    public async Task Send_WhenFailureIsExpected_LogsInformationWithoutException(string shape, string outcome)
    {
        var records = await FailAsync(shape, outcome);

        records.ShouldAllBe(r => r.Level == LogLevel.Information && r.Exception == null);
        records.ShouldAllBe(r => !r.Message.Contains("private text"));
        records.Count(r => r.Message.Contains(outcome)).ShouldBe(1);
    }

    /// <summary>Any other failure is one Error record that carries the exception.</summary>
    /// <param name="shape">Which dispatcher overload runs.</param>
    /// <param name="kind">The fault.</param>
    [Theory]
    [MemberData(nameof(Faults))]
    public async Task Send_WhenFailureIsAFault_LogsErrorWithException(string shape, string kind)
    {
        var records = await FailAsync(shape, kind);

        records.Single(r => r.Level == LogLevel.Error).Exception.ShouldNotBeNull();
    }

    private static async Task<IReadOnlyList<FakeLogRecord>> FailAsync(string shape, string kind)
    {
        var services = new ServiceCollection();
        services.AddLogging(logging => logging.AddFakeLogging());
        services.AddSingleton<IMeterFactory, TestMeterFactory>();
        var handlers = new Handlers();
        services.AddSingleton<ICommandHandler<FailCommand>>(handlers);
        services.AddSingleton<ICommandHandler<FailCommandWithResult, int>>(handlers);
        services.AddSingleton<IQueryHandler<FailQuery, int>>(handlers);
        services.AddCqrsDispatchers();
        await using ServiceProvider provider = services.BuildServiceProvider();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        var commands = scope.ServiceProvider.GetRequiredService<ICommandDispatcher>();
        var queries = scope.ServiceProvider.GetRequiredService<IQueryDispatcher>();
        CancellationToken ct = TestContext.Current.CancellationToken;

        await Should.ThrowAsync<Exception>(() => shape switch
        {
            "command" => commands.SendAsync(new FailCommand(kind), ct),
            "command with result" => commands.SendAsync<FailCommandWithResult, int>(new FailCommandWithResult(kind), ct),
            _ => queries.SendAsync<FailQuery, int>(new FailQuery(kind), ct),
        });

        return provider.GetFakeLogCollector().GetSnapshot();
    }
}
