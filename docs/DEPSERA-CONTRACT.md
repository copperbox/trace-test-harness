# Depsera Integration Contract

Frozen reference for what the harness pushes to depsera and what depsera does with it. Confirmed from a depsera codebase survey on 2026-05-23. See `PLAN.md` §2 for context.

## Endpoints

| Endpoint | Port | Body | Auth | Notes |
| --- | --- | --- | --- | --- |
| `POST /v1/traces` | 3001 | OTLP JSON (`resourceSpans[]`) | `Authorization: Bearer dps_*` | 2 MB cap |
| `POST /v1/metrics` | 3001 | OTLP JSON (`resourceMetrics[]`) | same | 1 MB cap |

Both endpoints are per-IP rate-limited (default 600 req/min) and per-key token bucketed (default 150k rpm).

## Response shape

```json
{ "partialSuccess": { "rejectedDataPoints": 0, "errorMessage": "" } }
```

## Service identity

`resource.attributes["service.name"]` is required. Unknown service names are auto-registered under the API key's team with `health_endpoint_format = "otlp"` and `poll_interval_ms = 0` (not polled).

## What depsera reads from a span

- **Span kind** — only `CLIENT (3)` and `PRODUCER (4)` trigger dependency discovery; all kinds are persisted.
- **Dependency target** resolved by priority chain on the span's attributes:
  1. `peer.service`
  2. `db.system` / `db.system.name` (cache if redis/memcached/valkey)
  3. `messaging.system`
  4. `rpc.system` / `rpc.system.name`
  5. `server.address`
  6. hostname of `url.full`
- **Dependency type** inferred from the same attrs (database / cache / message_queue / grpc / rest / other).
- **Latency** = `endTimeUnixNano − startTimeUnixNano`, aggregated per target.
- **Error** = `status.code === 2`.

## What depsera reads from a metric

Default metric -> field mapping (overridable per service via `schema_config`):

| OTLP metric | Field |
| --- | --- |
| `dependency.health.status` | `state` (0 OK / 1 WARN / 2 CRIT) |
| `dependency.health.healthy` | `healthy` |
| `dependency.health.latency` | `latency_ms` |
| `dependency.health.code` | `status_code` |
| `dependency.health.check_skipped` | `skipped` |

Default attribute -> label mapping: `dependency.name`, `dependency.type`, `dependency.impact`, `dependency.description`, `dependency.error_message`.

Histograms feed `p50/p95/p99/min/max/request_count` via linear interpolation; sums feed request counts.

## Auto-association

After ingest, depsera tries to link each dependency name to a registered service in the same team (case-insensitive exact match -> canonical alias lookup). Match -> row in `dependency_associations` with `is_auto_suggested = 1` (dashed edge in graph). User confirms or dismisses.
