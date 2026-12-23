# Backend — C# Coding Standards

> The general C# rules (naming, files, constructors, time, ids, nullability, `sealed`, async, exceptions, logging) are in the
> plugin skill `backend:backend-conventions`. This page holds what is specific to this repo.

## Tech Stack

| Concern | Choice |
|---|---|
| Runtime | .NET 10, C# 14 |
| API | ASP.NET Core Minimal APIs, typed results, built-in OpenAPI (`AddOpenApi`) + Scalar UI |
| ORM | EF Core 10 + Npgsql (Style 1) / Dapper + Npgsql (Style 2) — see `backend-persistence-styles.md` |
| Messaging | Custom outbox/inbox bus, in-process transport (RabbitMQ transport planned, `#168`) |
| Auth | OIDC / JWT bearer from Authentik, no session state |
| CQRS | Custom `ICommandDispatcher` / `IQueryDispatcher` (no MediatR) |
| Validation | Custom `ICommandValidator<TCommand>`, run by `ValidationCommandDispatcherDecorator` |
| Time | `TimeProvider` (`TimeProvider.System` in DI, `FakeTimeProvider` in tests) |
| Testing | xUnit + Shouldly + NSubstitute + Testcontainers |
| Packages | Central Package Management — versions in `Directory.Packages.props` only |

## Build settings (`Directory.Build.props`)

```xml
<PropertyGroup>
  <TargetFramework>net10.0</TargetFramework>
  <ImplicitUsings>enable</ImplicitUsings>
  <Nullable>enable</Nullable>
  <AnalysisMode>Recommended</AnalysisMode>
  <GenerateDocumentationFile>true</GenerateDocumentationFile>
  <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  <EnforceCodeStyleInBuild>true</EnforceCodeStyleInBuild>
</PropertyGroup>
```

Style rules live in the root `.editorconfig`. `dotnet format HomeSystem.slnx --verify-no-changes`
is a CI gate and part of `scripts/verify.sh`.

**SonarAnalyzer.CSharp** is a `GlobalPackageReference` in `Directory.Packages.props`, so its
default (Sonar way) rules run in every build and fail it like any CA rule. The few exceptions
live in `.editorconfig`: a rule that contradicts a repo rule (S927 vs. `ct`), or a false positive
scoped to the files it misfires on — each with a one-line reason.

## Where this repo adds to the general rules

- `using` directives go **inside** the file-scoped namespace, `System.*` first, then alphabetical. `dotnet format` enforces it.
- The name that `.WithName()` gives an endpoint is its key in the generated TypeScript types: `operations['ListProducts']`.
- `var` only where the type is apparent. Collections, LINQ results and numeric literals get an explicit type.
- `ConfigureAwait(false)` only in the `Shared.*` projects.
- No `ref` or `out` in domain and application code. `TryGetValue` in a local helper is fine.
- `TimeProvider.System` is registered in the host. Aggregates take `DateTimeOffset now` as a parameter.
- Aggregates and entities have an explicit `private` parameterless constructor for EF Core or Dapper, and a static `Create()`:
  `backend-ddd-patterns.md`.

```csharp
namespace Household.Application.Commands.RenameHousehold;

using Household.Domain.Repositories;
using Shared.Abstractions.Cqrs;

internal sealed class RenameHouseholdCommandHandler(...) : ICommandHandler<RenameHouseholdCommand> { }
```

## Exceptions

```csharp
throw new HouseholdDomainException("A household must keep at least one owner.");   // domain rule → 422
throw new NotFoundException($"Household {id} was not found.");                     // → 404
throw new ForbiddenException("Only an owner can rename the household.");           // → 403
```

Exceptions from `Shared.Abstractions.Core` become HTTP answers in one place: `backend-api-patterns.md`.

## Major versions

SkiaSharp:

- `SkiaSharp` and its native assets package have the same version. Bump both together.
- `DrawBitmap` without `SKSamplingOptions` is obsolete, so it breaks the build. Pass the options.
  `SKFilterMode.Nearest` keeps the output identical when a draw sits at integer offsets.
