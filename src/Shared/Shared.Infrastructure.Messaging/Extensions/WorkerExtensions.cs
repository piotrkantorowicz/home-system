namespace Shared.Infrastructure.Messaging.Extensions;

using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

/// <summary>
/// Registers background workers behind one switch, <c>Workers:Enabled</c> (default true). Integration-test
/// hosts turn it off so modules whose database the test does not start do not poll a missing server;
/// a test that needs a worker drives it through <c>RunOnceAsync</c>.
/// </summary>
public static class WorkerExtensions
{
    /// <summary>Configuration key of the switch.</summary>
    public const string EnabledKey = "Workers:Enabled";

    /// <summary>Whether background workers should run in this host.</summary>
    public static bool WorkersEnabled(this IConfiguration configuration) =>
        configuration.GetValue(EnabledKey, defaultValue: true);

    /// <summary>Adds <typeparamref name="TWorker"/> as a hosted service unless workers are switched off.</summary>
    public static IServiceCollection AddWorker<TWorker>(this IServiceCollection services, IConfiguration configuration)
        where TWorker : class, IHostedService
    {
        if (configuration.WorkersEnabled())
            services.AddHostedService<TWorker>();
        return services;
    }
}
