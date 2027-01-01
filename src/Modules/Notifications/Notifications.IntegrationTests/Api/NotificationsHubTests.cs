namespace Notifications.IntegrationTests.Api;

using System.Net.WebSockets;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using Notifications.IntegrationTests.Infrastructure;

/// <summary>The notification hub over a real WebSocket, with the host's own token validation.</summary>
[Collection(NotificationsDatabaseCollectionDefinition.Name)]
public sealed class NotificationsHubTests : IDisposable
{
    private const string Issuer = "https://auth.test/application/o/home-system/";
    private const string Audience = "home-system";
    private const char RecordSeparator = '\u001e';

    private static readonly RsaSecurityKey SigningKey = new(RSA.Create(2048)) { KeyId = "hub-test" };

    private readonly NotificationsApiFactory _root;
    private readonly WebApplicationFactory<Program> _factory;

    /// <summary>Creates the test class instance for one test, wired to the shared fixture.</summary>
    /// <param name="fixture">The shared fixture for this collection.</param>
    public NotificationsHubTests(NotificationsPostgresFixture fixture)
    {
        _root = new NotificationsApiFactory(fixture.ConnectionString);
        _factory = _root.WithWebHostBuilder(builder =>
        {
            builder.UseSetting("Authentication:Authentik:Authority", Issuer);
            builder.UseSetting("Authentication:Authentik:Audience", Audience);
            builder.ConfigureTestServices(services =>
            {
                services.Configure<AuthenticationOptions>(o => o.DefaultScheme = JwtBearerDefaults.AuthenticationScheme);
                services.PostConfigure<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme, o =>
                {
                    o.ConfigurationManager = null;
                    o.TokenValidationParameters.ValidIssuer = Issuer;
                    o.TokenValidationParameters.IssuerSigningKey = SigningKey;
                });
            });
        });
    }

    /// <summary>Disposes the application factories created for this test instance.</summary>
    public void Dispose() => _root.Dispose();

    /// <summary>When the token expires, the server ends the connection and tells the client that it may connect again.</summary>
    [Fact]
    public async Task Connection_WhenItsTokenExpires_EndsAndMayBeRenewed()
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        using var socket = await ConnectAsync(TimeSpan.FromSeconds(3), timeout.Token);

        var received = await ReadToEndAsync(socket, timeout.Token);

        received.ShouldStartWith("{}", customMessage: "the connection was accepted first");
        received.ShouldContain("\"type\":7");
        received.ShouldContain("\"allowReconnect\":true");
    }

    private async Task<WebSocket> ConnectAsync(TimeSpan lifetime, CancellationToken ct)
    {
        var uri = new Uri(_factory.Server.BaseAddress, $"/hubs/notifications?access_token={Token(lifetime)}");
        var socket = await _factory.Server.CreateWebSocketClient().ConnectAsync(uri, ct);
        var handshake = Encoding.UTF8.GetBytes("{\"protocol\":\"json\",\"version\":1}" + RecordSeparator);
        await socket.SendAsync(handshake, WebSocketMessageType.Text, endOfMessage: true, ct);
        return socket;
    }

    private static async Task<string> ReadToEndAsync(WebSocket socket, CancellationToken ct)
    {
        var text = new StringBuilder();
        var buffer = new byte[4096];
        while (true)
        {
            var result = await socket.ReceiveAsync(buffer, ct);
            if (result.MessageType == WebSocketMessageType.Close)
                return text.ToString();
            text.Append(Encoding.UTF8.GetString(buffer, 0, result.Count));
        }
    }

    private static string Token(TimeSpan lifetime)
    {
        var now = TimeProvider.System.GetUtcNow().UtcDateTime;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = Issuer,
            Audience = Audience,
            Subject = new ClaimsIdentity([new Claim("sub", $"auth|{Guid.NewGuid():N}")]),
            NotBefore = now.AddMinutes(-1),
            IssuedAt = now.AddMinutes(-1),
            Expires = now.Add(lifetime),
            SigningCredentials = new SigningCredentials(SigningKey, SecurityAlgorithms.RsaSha256),
        });
    }
}
