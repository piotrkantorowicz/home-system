---
name: mcp-tool-schema-regen
description: Use when an MCP tool schema snapshot test fails, or after changing an MCP tool name, description, annotation or schema.
category: testing
---

# Regenerate MCP tool schema snapshots

`ListTools_MatchesCheckedInSchemas` compares what `tools/list` returns with a checked-in
`tool-schemas.json`. Each module with such a test has its own file, under
`src/Modules/<Module>/<Module>.IntegrationTests/Mcp/`.

After an intended change, regenerate the file. Do not edit the JSON by hand.

```bash
MCP_SCHEMA_UPDATE=1 dotnet test --project src/Modules/<Module>/<Module>.IntegrationTests/<Module>.IntegrationTests.csproj \
  --filter-method "*ListTools_MatchesCheckedInSchemas"
```

Then:

1. Read `git diff` on `tool-schemas.json`: only the intended tool changed.
2. Run the test again without `MCP_SCHEMA_UPDATE`. It passes.
3. Commit the file with the code change.

The tests need Docker.
