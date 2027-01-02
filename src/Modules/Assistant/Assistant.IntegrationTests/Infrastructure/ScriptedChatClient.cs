namespace Assistant.IntegrationTests.Infrastructure;

using System.Collections.Concurrent;
using System.Runtime.CompilerServices;
using Microsoft.Extensions.AI;

/// <summary>
/// The model, scripted: each call takes the next queued response (a plain "ok" when the queue is empty)
/// and records what the agent sent, so tests can see the offered tools and the tool results.
/// </summary>
public sealed class ScriptedChatClient : IChatClient
{
    private readonly ConcurrentQueue<Func<ChatResponse>> _script = new();
    private readonly ConcurrentDictionary<ChatResponse, string> _failsAfterStreaming = new();

    /// <summary>The model id this client reports in <see cref="ChatClientMetadata"/>; tests that read telemetry set a unique one.</summary>
    public string ModelId { get; set; } = "scripted-model";

    /// <summary>Every call the agent made, in order.</summary>
    public ConcurrentQueue<(IReadOnlyList<ChatMessage> Messages, ChatOptions? Options)> Calls { get; } = new();

    /// <summary>Queues a model turn that reasons, then calls one tool. The reasoning block stays on the response so a later round in the same turn can be checked for it.</summary>
    /// <param name="thought">Reasoning text.</param>
    /// <param name="tool">Tool name.</param>
    /// <param name="arguments">Tool arguments.</param>
    public void ThinksThenCallsTool(string thought, string tool, Dictionary<string, object?>? arguments = null)
        => _script.Enqueue(() => new ChatResponse(new ChatMessage(ChatRole.Assistant,
            [new TextReasoningContent(thought), new FunctionCallContent($"call-{Guid.CreateVersion7():N}", tool, arguments ?? [])])));

    /// <summary>Queues a model turn that calls one tool.</summary>
    /// <param name="tool">Tool name.</param>
    /// <param name="arguments">Tool arguments.</param>
    /// <param name="usage">Token usage to report, or the default test usage.</param>
    public void CallsTool(string tool, Dictionary<string, object?>? arguments = null, UsageDetails? usage = null)
    {
        var call = new FunctionCallContent($"call-{Guid.CreateVersion7():N}", tool, arguments ?? []);
        _script.Enqueue(() => new ChatResponse(new ChatMessage(ChatRole.Assistant, [call])) { Usage = usage });
    }

    /// <summary>Queues a model turn that calls several tools at once.</summary>
    /// <param name="calls">Tool names with their arguments.</param>
    public void CallsTools(params (string Tool, Dictionary<string, object?> Arguments)[] calls)
        => _script.Enqueue(() => new ChatResponse(new ChatMessage(ChatRole.Assistant,
            [.. calls.Select(c => (AIContent)new FunctionCallContent($"call-{Guid.CreateVersion7():N}", c.Tool, c.Arguments))])));

    /// <summary>Queues a model turn that answers with text.</summary>
    /// <param name="text">The answer.</param>
    /// <param name="usage">Token usage to report, or the default test usage.</param>
    /// <param name="finishReason">Why the model stopped, when the provider says so.</param>
    public void Answers(string text, UsageDetails? usage = null, ChatFinishReason? finishReason = null)
        => _script.Enqueue(() => new ChatResponse(new ChatMessage(ChatRole.Assistant, text)) { Usage = usage, FinishReason = finishReason });

    /// <summary>
    /// Queues a model turn that answers with text plus a content type the history cannot serialize, so the turn
    /// finishes its model calls and then throws while the agent builds the <c>history</c> event.
    /// </summary>
    /// <param name="text">The answer.</param>
    public void AnswersThenBreaksHistory(string text)
        => _script.Enqueue(() => new ChatResponse(new ChatMessage(ChatRole.Assistant, [new TextContent(text), new UnserializableContent()])));

    /// <summary>Queues a model turn that streams its text and usage, then fails like a dropped connection.</summary>
    /// <param name="text">The text streamed before the failure.</param>
    /// <param name="error">The message of the failure.</param>
    public void FailsAfterStreaming(string text, string error = "connection dropped") => _script.Enqueue(() =>
    {
        var response = new ChatResponse(new ChatMessage(ChatRole.Assistant, text));
        _failsAfterStreaming[response] = error;
        return response;
    });

    /// <summary>Queues a model turn that fails like an unreachable provider.</summary>
    public void Fails() => _script.Enqueue(() => throw new HttpRequestException("provider down"));

    /// <summary>Queues a model turn that fails like a provider client whose own timeout ran out; the request itself is not cancelled.</summary>
    public void TimesOut() => _script.Enqueue(() => throw new TaskCanceledException("provider timeout", new TimeoutException()));

    /// <inheritdoc />
    public Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null, CancellationToken cancellationToken = default)
        => Task.FromResult(Next(messages, options));

    /// <inheritdoc />
    public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(
        IEnumerable<ChatMessage> messages, ChatOptions? options = null, [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        await Task.Yield();
        ChatResponse response = Next(messages, options);
        foreach (ChatResponseUpdate update in response.ToChatResponseUpdates())
            yield return update;

        if (_failsAfterStreaming.TryGetValue(response, out string? error))
            throw new HttpRequestException(error);
    }

    /// <inheritdoc />
    public object? GetService(Type serviceType, object? serviceKey = null)
        => serviceType == typeof(ChatClientMetadata) ? new ChatClientMetadata("scripted", null, ModelId) : null;

    /// <inheritdoc />
    public void Dispose()
    {
    }

    private ChatResponse Next(IEnumerable<ChatMessage> messages, ChatOptions? options)
    {
        Calls.Enqueue(([.. messages], options));
        ChatResponse response = _script.TryDequeue(out Func<ChatResponse>? next) ? next() : new ChatResponse(new ChatMessage(ChatRole.Assistant, "ok"));
        response.Usage ??= new UsageDetails { InputTokenCount = 100, OutputTokenCount = 10 };
        return response;
    }
}

/// <summary>An <see cref="AIContent"/> subtype the AI JSON options do not know, so serializing it throws.</summary>
#pragma warning disable S2094 // a marker type: being unknown to the serializer is the point
internal sealed class UnserializableContent : AIContent;
#pragma warning restore S2094
