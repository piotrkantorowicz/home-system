namespace Assistant.IntegrationTests.Api;

using System.Text.Json;
using Assistant.Api;
using Microsoft.Extensions.AI;

/// <summary>#1081 — the names behind the ids of a held write, for every way the tools spell them.</summary>
public sealed class HeldNamesTests
{
    private const string One = "019a0000-0000-7000-8000-000000000001";
    private const string Two = "019a0000-0000-7000-8000-000000000002";

    /// <summary>Each shape a tool returns names the id it holds.</summary>
    /// <param name="result">A tool result.</param>
    [Theory]
    [InlineData($$"""{"items":[{"id":"{{One}}","name":"Right","ownerPersonId":"{{Two}}"}]}""")]
    [InlineData($$"""[{"id":"{{Two}}","name":"Oat soup","productId":"{{One}}","productName":"Right"}]""")]
    [InlineData($$"""{"accountId":"{{One}}","name":"Right"}""")]
    [InlineData($$"""{"participants":[{"personId":"{{One}}","displayName":"Right"}]}""")]
    [InlineData($$"""{"id":"{{Two}}","shares":[{"personId":"{{One}}","personDisplayName":"Right","amount":"5.00"}]}""")]
    [InlineData($$"""{"owners":[{"personId":"{{One}}","name":"Right","total":"5.00"}]}""")]
    [InlineData($$"""{"id":"{{Two}}","name":"Shop","paidByPersonId":"{{One}}","paidByDisplayName":"Right"}""")]
    [InlineData($$"""{"id":"{{Two}}","name":"Savings","ownerPersonId":"{{One}}","ownerName":"Right"}""")]
    [InlineData($$"""{"id":"{{Two}}","slotId":"{{One}}","slot":"Right"}""")]
    public void For_NameBesideTheId_IsFound(string result)
        => Names(result).ShouldBe(new Dictionary<string, string> { [One] = "Right" });

    /// <summary>The name of the item itself, a failed call and the model's own text never name an id.</summary>
    /// <param name="result">A tool result.</param>
    [Theory]
    [InlineData($$"""{"id":"{{Two}}","name":"Everyday","ownerPersonId":"{{One}}"}""")]
    [InlineData($$"""{"id":"{{Two}}","name":"Oat soup","productId":"{{One}}"}""")]
    [InlineData($"Wallet {One} was not found.")]
    [InlineData($$"""{"id":"{{One}}","name":" "}""")]
    public void For_NoNameOfTheId_LeavesItOut(string result) => Names(result).ShouldBeEmpty();

    /// <summary>A renamed item shows the name the latest result gave.</summary>
    [Fact]
    public void For_RenamedItem_UsesTheLatestName()
        => Names($$"""{"id":"{{One}}","name":"Old"}""", $$"""{"id":"{{One}}","name":"New"}""")[One].ShouldBe("New");

    private static Dictionary<string, string> Names(params string[] results)
        => HeldNames.For(
            JsonSerializer.SerializeToElement(new { rows = new[] { new { productId = One } } }),
            [
                new ChatMessage(ChatRole.Assistant, [new FunctionCallContent("call", "x", new Dictionary<string, object?> { ["id"] = One, ["name"] = "Made up" })]),
                .. results.Select(r => new ChatMessage(ChatRole.Tool, [new FunctionResultContent("call", r)])),
            ]);
}
