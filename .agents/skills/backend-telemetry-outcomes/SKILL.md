---
name: backend-telemetry-outcomes
description: Use when changing span status, cqrs.outcome or outcome tags, an exception mapping, or spans and counters for workers, consumers, tools or assistant turns.
category: observability
---

# Telemetry outcomes

Names, instruments and attribute rules are in `docs/rules/backend-observability.md`. Keep that
doc in step with the code: check each backticked name against the source.

Span status means fault, not failure. An exception the API answers with a 4xx, and a client
abort, has its own `cqrs.outcome` and leaves the span Unset.

## CQRS

- The outcome switch in `CqrsTelemetry` (`Scope.End`) mirrors the status codes in
  `ApplicationExceptionHandler.Map`: `validation_error` (400), `forbidden` (403), `not_found`
  (404), `conflict` (409), `rejected` (422, `DomainException`), `cancelled`
  (`OperationCanceledException`). Everything else is `error`, the only outcome that sets Error.
- A new exception type goes into the handler and the switch in the same change, with a test in
  `CqrsTelemetryTests`.
- A command dispatched by an endpoint is a child of the request's server span. Assert
  `ParentSpanId` and `TraceId`.

## Messaging and workers

- Consumer span: cancelled by shutdown, it stays Unset. A payload that does not deserialise sets
  Error. Wrap the whole dispatch, and skip only cancellation of the dispatch token.
- Outbox `traceparent`: store only a W3C id. The column is `varchar(55)`.
- A worker tick is a root span: clear `Activity.Current` before starting it, stop the span, then
  restore the ambient activity. Assert that it is restored.
- Per-batch detail goes as tags on the tick span, not on a second span.
- A gauge query on a tick runs at most once per interval, is skipped when cancelled, and never
  lets its exception replace the tick's own.

## Tools and assistant turns

- A tool name from a caller or a model is untrusted. A name that is not registered is `unknown`
  on metrics and span tags. The log keeps the raw name.
- A throwing MCP tool records `error` on the metric and the exception type name in the log. Do not
  add an `exception` outcome.
- A cancelled assistant tool call records no outcome and no count, and leaves the span Unset.
  The MCP duration metric records it as `cancelled`.
- An assistant turn is counted once, in a `finally`. A failure always counts, even if the client
  left. A cancelled turn that did not fail counts nothing.

## Tests

- CQRS: `ActivityListener` and `TestMeterFactory` in `Shared.Cqrs.Tests`.
- End to end: `ObservabilityHost` in `Shared.Web.IntegrationTests`.
- A global `ActivityListener` sees every span in the process. Send a fresh `traceparent` per test
  and keep only its trace id.
- Read counters with `MetricCollector<T>` on the host's `IMeterFactory`. A library meter that
  does not come from that factory needs a `MeterListener`.
- The in-process transport calls handlers by reflection, so a handler that throws synchronously
  arrives as `TargetInvocationException`. Make a fake return a faulted `Task`.
- Export to the dashboard and a leak check on the raw JSON: `scripts/otlp-smoke.sh`.
