namespace Shared.Web.IntegrationTests;

using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

/// <summary>
/// Integration-test hosts start one module's database; every other module's worker would poll a server that
/// is not there. <c>appsettings.Testing.json</c> switches <c>Workers:Enabled</c> off for the whole host.
/// </summary>
public sealed class TestingHostWorkersTests
{
    /// <summary>The Testing host registers no outbox, retry, reminder, cleanup or FX worker.</summary>
    [Fact]
    public async Task Host_InTestingEnvironment_RegistersNoModuleWorkers()
    {
        await using var root = new WebApplicationFactory<Program>();
        var factory = root.WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            // Outside Development the bearer handler refuses an http:// authority on every request.
            builder.UseSetting("Authentication:Authentik:Authority", "https://auth.example.test");
        });

        IEnumerable<string> workers = factory.Services.GetServices<IHostedService>()
            .OfType<BackgroundService>()
            .Select(service => service.GetType().FullName ?? string.Empty)
            .Where(name => !name.StartsWith("Microsoft.", StringComparison.Ordinal)
                && !name.StartsWith("OpenTelemetry.", StringComparison.Ordinal));

        workers.ShouldBeEmpty();
    }
}
