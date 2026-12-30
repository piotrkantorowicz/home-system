namespace Assistant.IntegrationTests.Infrastructure;

using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json;

/// <summary>
/// Stands in for the provider on the wire and records each request. Answers with the next queued Anthropic
/// stream, or, when none is queued, like an OpenAI-compatible provider: a streamed "Hi" and a usage of
/// 40 input / 2 output tokens. No network.
/// </summary>
public sealed class StubProviderHandler : HttpMessageHandler
{
    private const string Stream = """
        data: {"id":"c1","object":"chat.completion.chunk","created":0,"model":"test-model","choices":[{"index":0,"delta":{"role":"assistant","content":"Hi"},"finish_reason":null}]}

        data: {"id":"c1","object":"chat.completion.chunk","created":0,"model":"test-model","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

        data: {"id":"c1","object":"chat.completion.chunk","created":0,"model":"test-model","choices":[],"usage":{"prompt_tokens":40,"completion_tokens":2,"total_tokens":42}}

        data: [DONE]


        """;

    private readonly ConcurrentQueue<string> _script = new();

    /// <summary>Every request sent, with its body.</summary>
    public ConcurrentQueue<(HttpRequestMessage Request, string Body)> Requests { get; } = new();

    /// <summary>Queues an Anthropic answer that thinks, with a signature, and then calls one tool.</summary>
    /// <param name="thought">The thinking text; the signature is "signature of" this text.</param>
    /// <param name="tool">Tool name.</param>
    /// <param name="arguments">Tool arguments.</param>
    public void AnthropicThinksThenCallsTool(string thought, string tool, Dictionary<string, object?> arguments)
        => _script.Enqueue(AnthropicStream("tool_use",
            (new { type = "thinking", thinking = "", signature = "" },
                [new { type = "thinking_delta", thinking = thought }, new { type = "signature_delta", signature = $"signature of {thought}" }]),
            (new { type = "tool_use", id = $"toolu_{Guid.CreateVersion7():N}", name = tool, input = new { } },
                [new { type = "input_json_delta", partial_json = JsonSerializer.Serialize(arguments) }])));

    /// <summary>Queues an Anthropic answer with text.</summary>
    /// <param name="text">The answer.</param>
    public void AnthropicAnswers(string text)
        => _script.Enqueue(AnthropicStream("end_turn", (new { type = "text", text = "" }, [new { type = "text_delta", text }])));

    /// <inheritdoc />
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Requests.Enqueue((request, request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken)));
        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(_script.TryDequeue(out string? next) ? next : Stream.ReplaceLineEndings("\n"), Encoding.UTF8, "text/event-stream"),
        };
    }

    private static string AnthropicStream(string stopReason, params (object Start, object[] Deltas)[] blocks)
    {
        var stream = new StringBuilder();
        void Send(string type, object data) => stream.Append("event: ").Append(type).Append("\ndata: ").Append(JsonSerializer.Serialize(data)).Append("\n\n");

        Send("message_start", new
        {
            type = "message_start",
            message = new
            {
                id = "msg_1",
                type = "message",
                role = "assistant",
                model = "test-model",
                content = Array.Empty<object>(),
                stop_reason = (string?)null,
                stop_sequence = (string?)null,
                usage = new { input_tokens = 40, output_tokens = 1 },
            },
        });
        for (var index = 0; index < blocks.Length; index++)
        {
            Send("content_block_start", new { type = "content_block_start", index, content_block = blocks[index].Start });
            foreach (object delta in blocks[index].Deltas)
                Send("content_block_delta", new { type = "content_block_delta", index, delta });
            Send("content_block_stop", new { type = "content_block_stop", index });
        }

        Send("message_delta", new
        {
            type = "message_delta",
            delta = new { stop_reason = stopReason, stop_sequence = (string?)null },
            usage = new { output_tokens = 2 },
        });
        Send("message_stop", new { type = "message_stop" });
        return stream.ToString();
    }
}
