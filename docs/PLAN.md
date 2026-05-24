# trace-test-harness — Implementation Plan

A local-only dev tool that sits next to [depsera](../../depsera) and simulates services pushing OTLP telemetry. Used to exercise depsera features end-to-end on a developer laptop.

> Depsera is the system under test. Everything here is built to feed it realistic, toggleable traffic.

---

## 1. Locked decisions

| Area | Choice |
| --- | --- |
| Stack | Node + Express + TypeScript (server), React + Vite + TypeScript (client). Same versions as depsera (TS 5.4.5, React 18, Express 4.21) for code/type parity. |
| Service model | Each simulated service is **both** an in-process OTLP emitter (always-on by default) **and** a real HTTP listener exposing a configurable `/health` endpoint depsera can poll. |
| Auth to depsera | User pastes per-team `dps_*` API keys into the harness UI; harness stores them per simulated team. No auto-provisioning. |
| Topology authoring | Builder UI in the React app + a small library of canned preset topologies (loadable/forkable). |
| Scenario controls | Per-service detail page with toggles **and** a global Scenarios panel for orchestrated multi-service runs. |
| Persistence | SQLite file (`./data/harness.sqlite`) holds topology, pasted API keys, toggle state, scenario history. |
| Runtime | Per-service start/stop; running services emit continuously at their configured cadence. One-off bursts ("send 50 error spans now") can be fired on top. |
| Multi-tier | Pure DAG of edges between services. No explicit layer/tier label — matches depsera's model exactly. See §3.5. |
| Deployment | None. Runs locally via `npm run dev`. No Docker, no prod build path. |

---

## 2. Depsera integration contract (frozen reference)

This is what the harness pushes to and what depsera will do with it. Confirmed from a depsera codebase survey on 2026-05-23.

### Endpoints

| Endpoint | Port | Body | Auth | Notes |
| --- | --- | --- | --- | --- |
| `POST /v1/traces` | 3001 | OTLP JSON (`resourceSpans[]`) | `Authorization: Bearer dps_*` | 2 MB cap |
| `POST /v1/metrics` | 3001 | OTLP JSON (`resourceMetrics[]`) | same | 1 MB cap |

Both endpoints are per-IP rate-limited (default 600 req/min) and per-key token bucketed (default 150k rpm).

### Response shape

```json
{ "partialSuccess": { "rejectedDataPoints": 0, "errorMessage": "" } }
```

### Service identity

`resource.attributes["service.name"]` is required. Unknown service names are auto-registered under the API key's team with `health_endpoint_format = "otlp"` and `poll_interval_ms = 0` (not polled).

### What depsera reads from a span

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

### What depsera reads from a metric

Default metric → field mapping (overridable per service via `schema_config`):

| OTLP metric | Field |
| --- | --- |
| `dependency.health.status` | `state` (0 OK / 1 WARN / 2 CRIT) |
| `dependency.health.healthy` | `healthy` |
| `dependency.health.latency` | `latency_ms` |
| `dependency.health.code` | `status_code` |
| `dependency.health.check_skipped` | `skipped` |

Default attribute → label mapping: `dependency.name`, `dependency.type`, `dependency.impact`, `dependency.description`, `dependency.error_message`.

Histograms feed `p50/p95/p99/min/max/request_count` via linear interpolation; sums feed request counts.

### Auto-association

After ingest, depsera tries to link each dependency name to a registered service in the same team (case-insensitive exact match → canonical alias lookup). Match → row in `dependency_associations` with `is_auto_suggested = 1` (dashed edge in graph). User confirms or dismisses.

---

## 3. Harness architecture

```
trace-test-harness/
├── server/                        # Node + Express + TS
│   ├── src/
│   │   ├── index.ts               # Express bootstrap
│   │   ├── db/                    # SQLite schema + migrations + stores
│   │   ├── routes/                # REST API for the React client
│   │   │   ├── teams.ts
│   │   │   ├── services.ts
│   │   │   ├── dependencies.ts
│   │   │   ├── scenarios.ts
│   │   │   ├── bursts.ts
│   │   │   └── presets.ts
│   │   ├── otlp/                  # OTLP JSON builders (typed against depsera's wire format)
│   │   │   ├── traces.ts          # build ExportTraceServiceRequest
│   │   │   ├── metrics.ts         # build ExportMetricsServiceRequest (gauge/histogram/sum)
│   │   │   └── attrs.ts           # helpers for span attribute groups (http/db/messaging/rpc)
│   │   ├── emitter/               # per-service emitter engine
│   │   │   ├── ServiceEmitter.ts  # one running emitter loop per service
│   │   │   ├── EmitterManager.ts  # start/stop, lifecycle, scenario coordination
│   │   │   ├── profiles.ts        # latency profiles (baseline / p95-spike / p99-spike / sustained / recovery)
│   │   │   └── bursts.ts          # one-off burst executor
│   │   ├── mockServer/            # per-service HTTP /health listener
│   │   │   ├── MockServiceHost.ts # spins up an HTTP server on a chosen port per service
│   │   │   └── responders/        # default / schema / prometheus formats
│   │   ├── scenarios/             # named multi-service scenarios
│   │   │   ├── cascadeFailure.ts
│   │   │   ├── autoDiscoverBurst.ts
│   │   │   ├── rateLimitStorm.ts
│   │   │   ├── flapStorm.ts
│   │   │   └── index.ts           # registry
│   │   └── depseraClient.ts       # POST /v1/traces and /v1/metrics with key lookup
│   ├── presets/                   # canned topology JSON files
│   │   ├── single-service.json
│   │   ├── three-team-ecommerce.json
│   │   └── cross-team-fanout.json
│   └── package.json
├── client/                        # React + Vite + TS
│   ├── src/
│   │   ├── pages/
│   │   │   ├── Topology.tsx       # builder canvas
│   │   │   ├── Teams.tsx          # team list + API key paste
│   │   │   ├── ServiceDetail.tsx  # per-service toggles
│   │   │   ├── Scenarios.tsx      # global scenario panel
│   │   │   └── Activity.tsx       # recent pushes / errors / depsera responses
│   │   ├── components/
│   │   │   ├── TopologyCanvas.tsx # React Flow or similar
│   │   │   ├── LatencyProfilePicker.tsx
│   │   │   ├── SpanKindMixEditor.tsx
│   │   │   └── ApiKeyField.tsx
│   │   ├── api/                   # typed client for harness REST
│   │   └── main.tsx
│   └── package.json
├── docs/
│   ├── PLAN.md                    # this file
│   ├── DEPSERA-CONTRACT.md        # condensed protocol notes (extract of §2)
│   └── PRESETS.md                 # description of canned topologies
├── data/                          # gitignored — harness.sqlite lives here
├── package.json                   # root scripts (`npm run dev` = concurrently)
├── README.md
└── .gitignore
```

### Data model (harness's own SQLite)

```sql
CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  depsera_api_key TEXT,           -- pasted by user; NULL until provided
  notes TEXT
);

CREATE TABLE services (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id),
  name TEXT NOT NULL,             -- becomes service.name in OTLP
  http_port INTEGER,              -- mock /health listener port (NULL = no listener)
  health_format TEXT NOT NULL,    -- 'default' | 'schema' | 'prometheus' | 'otlp_only'
  schema_config_json TEXT,        -- optional; mirrors depsera MetricSchemaConfig
  is_running INTEGER DEFAULT 0,
  emit_interval_ms INTEGER DEFAULT 5000,
  toggles_json TEXT NOT NULL      -- see Toggle catalog below
);

CREATE TABLE dependencies (
  id TEXT PRIMARY KEY,
  from_service_id TEXT NOT NULL REFERENCES services(id),
  to_service_id TEXT,             -- NULL = external (e.g. "stripe", "postgres-main")
  external_name TEXT,             -- used when to_service_id NULL
  dep_type TEXT NOT NULL,         -- rest | grpc | database | cache | message_queue | other
  attrs_json TEXT                 -- baseline attrs to merge into emitted spans
);

CREATE TABLE scenario_runs (
  id TEXT PRIMARY KEY,
  scenario_key TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  status TEXT,                    -- running | completed | aborted | failed
  params_json TEXT,
  log_json TEXT
);

CREATE TABLE push_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id TEXT,
  endpoint TEXT NOT NULL,         -- '/v1/traces' | '/v1/metrics'
  status_code INTEGER,
  response_body TEXT,
  emitted_at INTEGER NOT NULL,
  span_count INTEGER,
  metric_count INTEGER
);
```

---

## 3.5. Topology = DAG, no tier label

The harness models multi-tier topologies as a **directed acyclic graph of services and dependencies, nothing more**. There is no `tier`, `layer`, `rank`, or `depth` column anywhere. This section spells out what that means and why, because it shapes a lot of the rest of the system.

### What it means concretely

- `services` table has no `tier` field. Neither does `dependencies`.
- The builder UI has no "Pick a tier" dropdown when adding a service. The only act of authoring is: drop a service node, then draw an edge from it to another node (an existing service or a new external).
- "Service A is upstream of Service B" is a derived fact from the edge set, never a stored attribute.
- A topology like `edge-api → orders-service → orders-db` is **three nodes and two edges**. There is no "edge-api lives in tier 0, orders-service in tier 1, orders-db in tier 2" record.
- A diamond — e.g. `frontend → users-api → user-db` and `frontend → users-api → cache` — is allowed and trivial. So is fan-in, fan-out, and shared infra (one DB referenced by N services).
- Cycles are rejected at edge-creation time. (Depsera itself tolerates cycles in raw data but its graph builder breaks them; we forbid them up-front so scenarios are deterministic.)

### Why we chose this over a labeled tier

1. **Depsera's own model has no tier**, so a stored tier would only ever exist in the harness — a fiction the harness is testing nothing about. The "tier" of a depsera service is always emergent from `dependency_associations`. Adding a label here would create a representational gap and invite tests that pass in the harness but fail against real depsera traffic.
2. **Topological position drifts.** A "tier 1" service today is "tier 2" tomorrow once someone wedges a new caller above it. A stored tier would go stale; a recomputed one wouldn't. So just always recompute.
3. **Cross-team fan-out is the hard case for tiers.** When Team A's `orders-service` calls Team B's `inventory-service`, which both call shared `postgres-main`, the "tier" of each depends on which root you traverse from. Storing one number is wrong for all the other roots.
4. **Cycles** (intentional or accidental) make tier numbering ill-defined. A pure DAG with no labels just refuses cycles and moves on.
5. **It collapses two concepts to one.** "What depends on what" is the whole topology. Layers are a view, not a fact.

### What replaces "tier" for the things we still want

| Thing the user wants | How the pure-DAG model gives it |
| --- | --- |
| Visually see the topology as layered | Builder canvas runs a layered auto-layout (e.g. dagre top-down) at render time. Rank is recomputed from edges on every layout pass; nothing is persisted. |
| "Run a scenario starting at the leaves" | Topological sort over the current edge set. Leaves = nodes with no outgoing edges; roots = nodes with no incoming edges. |
| "Cascade upward from a failing service" | BFS along reverse edges from the chosen failing node. The `cascade-failure` scenario in §5 walks this without consulting any stored tier. |
| "Group services for browsing" | That's what **team** is for. Teams are stored and meaningful (they own services, they own API keys); they are an ownership grouping, not a topological one. |
| Optional visual grouping ("frontend / api / data" badges) | Done in the UI via a free-text **tag** on the service — purely cosmetic, surfaced as a chip, never sent to depsera, never read by scenarios. Open question whether even this is worth shipping in v1; default is no. |

### How scenarios use the graph

Everything in §5 operates on the edge set directly:

- `cascade-failure` — start at one node, BFS over reverse-edges; at each hop, flip the toggled health state on the harness side of that service and let depsera see the propagation through its own ingestion path. No tier counter; just hops from the seed.
- `auto-discover-burst` — pick N nodes; have each emit a span with an unknown peer name. The graph isn't even consulted for ordering.
- `cross-team-fanout` — pick a root and inspect its outgoing edges; the "fanout" is just the cardinality, not a tier descent.
- `partial-push-drift` — operates on a single node; the graph is irrelevant.

The point: **no scenario needs a stored tier**, so storing one would be dead weight that could only diverge.

### Builder UX implications

- **Drag-to-connect** is the only authoring gesture. No "set parent" dropdown, no "indent under" affordance.
- **Auto-layout button** runs dagre (or similar) and snaps nodes into visual ranks. User can drag to override visually; the layout is purely client-side cosmetic and not persisted with the topology (so reloading a preset always re-derives layout from the current edges).
- **Preset JSON files** in `presets/` follow suit: a flat list of services and a flat list of edges. No `tier` key. Example shape:
  ```json
  {
    "name": "three-team-ecommerce",
    "teams": [{ "id": "t-edge", "name": "edge-team" }, ...],
    "services": [
      { "id": "s-frontend", "team_id": "t-edge", "name": "frontend" },
      { "id": "s-orders",   "team_id": "t-orders", "name": "orders-service" },
      { "id": "s-orders-db","team_id": "t-data",  "name": "orders-db" }
    ],
    "dependencies": [
      { "from": "s-frontend", "to": "s-orders" },
      { "from": "s-orders",   "to": "s-orders-db" }
    ]
  }
  ```

### What this rules out (deliberately)

- No "promote this service to tier 0" action.
- No filter like "show me only tier-1 services" — equivalent queries become "show me services with no incoming edges" or "show me services owned by Team X", which are answerable from the actual model.
- No tier-aware emission rules. A service's emit cadence and toggles are properties of the service itself, not of where it sits in the graph.

### When we would revisit

Only if depsera grows a first-class tier concept (it currently doesn't, and the trace-first pivot in DPS-109 doubles down on emergence-over-labels). At that point the harness mirrors whatever depsera adopts — but until then, stay flat.

---

## 4. Toggle catalog (per-service)

These are the switches that map 1:1 to depsera features. Each lives under `services.toggles_json` as a discriminated union; UI renders one section per group.

### Health & state
- `health_state`: `ok | warn | critical | down` — drives both the polled `/health` response and the emitted `dependency.health.status` gauge.
- `circuit_breaker_force_open`: skips emission for 5 min to trip depsera's polling backoff (only meaningful when `health_format != otlp_only`).
- `skipped_deps`: list of dependency IDs to mark as `skipped: true`.

### Latency
- `latency_profile`: `baseline | p95_spike | p99_spike | sustained_high | recovery`.
- `latency_unit`: `ms | s` (drives metric unit field + values).
- `histogram_enabled`: emit histograms in addition to gauges (exercises depsera's percentile path).

### Errors
- `error_rate_pct`: 0–100. Fraction of CLIENT spans tagged `status.code = 2`.
- `error_5xx_pct`: subset of errors that include `http.response.status_code` in 5xx range.
- `error_4xx_pct`: same for 4xx.

### Span shape
- `span_kinds`: weighted mix across `SERVER / CLIENT / PRODUCER / CONSUMER / INTERNAL`. Default favors CLIENT+SERVER.
- `attribute_groups`: which attribute families to include — `http`, `db`, `messaging`, `rpc`, `custom`. Drives target resolution priority.
- `structured_attrs`: include `arrayValue` / `kvlistValue` (exercises DPS-107).

### Discovery
- `unknown_service_name`: if true, override `service.name` in pushes so depsera auto-registers a fresh service (exercises auto-create).
- `new_external_dep`: pick a random external name not in the harness topology each emit (exercises external node first-seen).
- `dep_name_for_match`: spoof a dependency name matching another team's service (exercises cross-team auto-association).

### Schema / mapping
- `custom_metric_names`: rename emitted metric names (exercises `schema_config` mapping and DPS-106 validation).
- `partial_push`: only emit a subset of metric fields (exercises DPS-104 partial push regression).

### Volume / rate
- `emit_interval_ms`: how often the always-on loop ticks.
- `spans_per_emit`: how many spans go in each push.
- `force_rate_limit`: temporarily emit at high rate to trip 429.

### Manifest / aliasing (read-only for v1)
Phase out of v1; the harness only ever pushes — manifest sync is depsera reading from a URL elsewhere. We'll add a tiny static manifest hosting endpoint in v2 if desired.

---

## 5. Global scenarios

Each lives in `server/src/scenarios/` and orchestrates multiple services. Triggered from the Scenarios page, runs are logged to `scenario_runs`.

| Scenario | What it does |
| --- | --- |
| `cascade-failure` | Pick a leaf service, flip to `critical`, then walk upstream tier-by-tier flipping each caller after a configurable delay. |
| `auto-discover-burst` | Have N services emit spans referencing unknown peer names; verify depsera surfaces them as suggested associations. |
| `rate-limit-storm` | One service exceeds its per-key rpm; harness captures the 429s and surfaces them in Activity. |
| `flap-storm` | One dependency rapidly toggles healthy↔unhealthy to exercise depsera's flap protection + alert cooldown. |
| `cross-team-fanout` | Service in Team A calls services in Teams B, C, D; checks edges render across teams. |
| `partial-push-drift` | Send full state, then drip in partial pushes; checks DPS-104 fix. |
| `schema-mismatch` | Emit metrics with custom names that *don't* match the service's `schema_config`; checks unmapped warnings. |

---

## 6. Implementation workstreams (parallelizable)

Each is a self-contained unit one subagent can take. They depend only on the contracts in §2–§4.

| # | Workstream | Outputs |
| --- | --- | --- |
| **A** | **Repo scaffolding** | Root `package.json` with `npm run dev` via concurrently; `server/` + `client/` workspaces; TS configs; `.gitignore`; baseline README. |
| **B** | **Harness DB layer** | SQLite migrations + better-sqlite3 stores for the 5 tables in §3. Repository pattern, no service logic. |
| **C** | **OTLP builders** | `server/src/otlp/{traces,metrics,attrs}.ts` — pure functions producing valid OTLP JSON matching depsera's parsed shape. Unit tests against captured fixtures from depsera's own test files (`server/src/routes/otlp/traces.test.ts`). |
| **D** | **Depsera client** | `depseraClient.ts` — `pushTraces(teamId, payload)` and `pushMetrics(teamId, payload)` looking up the team's pasted key, hitting `http://localhost:3001/v1/{traces,metrics}`, logging responses to `push_log`. |
| **E** | **Mock HTTP /health host** | One HTTP listener per service, ports auto-assigned (start at 4100). Responders for `default`, `schema`, `prometheus` formats. Toggle-driven response shape. |
| **F** | **Emitter engine** | `ServiceEmitter` (one running loop per service, honors toggles + profiles) + `EmitterManager` (start/stop/bursts). Wired to D for pushes. |
| **G** | **Latency profiles + error injection** | Implementations of the 5 latency profiles and the error rate dice — pure functions consumed by F. |
| **H** | **Scenario runtime** | Scenario registry + executor; persists runs to `scenario_runs`. Each scenario in §5 is one file. |
| **I** | **REST API for client** | `server/src/routes/*` — CRUD for teams/services/deps; POST start/stop/burst; GET activity/push_log; preset load. |
| **J** | **React app — Teams + API keys** | Teams page with paste-key UX (write-only display of presence; no recall of full key after save). |
| **K** | **React app — Topology builder** | TopologyCanvas page with React Flow; add/remove services and dependency edges; load preset; export current as JSON. |
| **L** | **React app — Service detail + toggles** | Per-service page exposing the §4 toggle catalog with friendly groupings. Start/stop button. Send-burst button. |
| **M** | **React app — Scenarios panel + Activity** | Scenarios page lists registry, runs scenario with params, streams progress. Activity page tails `push_log`. |
| **N** | **Presets** | Author 3 canned topology JSON files (single-service, three-team-ecommerce, cross-team-fanout) and a loader endpoint. |

Suggested wave order:
1. **A** (blocks everything)
2. Parallel: **B, C, E, J**
3. Parallel: **D, G, K, N** (needs C and/or B)
4. Parallel: **F, I, L** (needs D + B + E)
5. Parallel: **H, M** (needs F + I)

Each workstream should land with tests where applicable (per global rule). C in particular must have payload-shape tests cross-referenced against depsera's own ingest tests.

---

## 7. Out of scope (v1)

- No production build / Docker / deployment.
- No alerting integrations *inside* the harness — depsera handles alerts; the harness only generates the conditions.
- No manifest hosting endpoint (deferred).
- No fake OIDC — harness has no auth of its own; assumed single-user on localhost.
- No data importing from real depsera runs.

---

## 8. Open follow-ups (capture, don't block)

- If the per-key rate-limit storm scenario proves chatty, add a soft cap on push frequency to keep depsera responsive during dev.
- Decide whether the React app should embed a "go to depsera" deep-link button per service (would require knowing depsera's URL — easy env var).
- Possible v2: harness can host a static manifest JSON for any team to exercise depsera's manifest sync drift detection.
