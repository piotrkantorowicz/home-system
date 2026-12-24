namespace DietPlanner.IntegrationTests.Infrastructure;

/// <summary>xUnit collection that shares one <see cref="DatabaseFixture"/> across its classes; most classes use a per-class fixture instead.</summary>
[CollectionDefinition(Name)]
public sealed class DatabaseCollectionDefinition : ICollectionFixture<DatabaseFixture>
{
    /// <summary>Collection name used in <c>[Collection]</c> attributes.</summary>
    public const string Name = "Database";
}
