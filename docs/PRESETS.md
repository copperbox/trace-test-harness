# Canned topology presets

The harness ships with three topology JSON files in `server/presets/`. Each is loadable via the preset loader (`server/src/db/presetLoader.ts`) and the matching REST endpoint in Workstream I. Applying a preset is destructive — it wipes all teams, services, and dependencies first, then inserts the preset's records verbatim (IDs preserved).

Preset shape follows §3.5 of `PLAN.md`: flat `teams`, flat `services`, flat `dependencies` with `from`/`to`/`external_name`. There is no `tier`, `layer`, `rank`, or `depth` anywhere.

## single-service

The minimal useful topology: one team (`solo-team`) owning one service (`solo-app`) with no dependencies. It exists to smoke-test the harness against a single depsera service — verify the emitter loop runs, `/v1/traces` and `/v1/metrics` are reachable with a pasted `dps_*` key, and the service appears in depsera's registry. No cross-team behavior, no edge resolution, no fan-out — just the happy path.

## three-team-ecommerce

A three-team e-commerce slice: `edge-team` owns the frontend, `orders-team` owns `orders-service` and `inventory-service`, `data-team` owns `orders-db` and `orders-cache`. The dependency set forms a DAG (`frontend` -> `orders-service` -> {`orders-db`, `inventory-service`, `orders-cache`, external `stripe`}; `inventory-service` -> `orders-db`). It exercises depsera's dependency-type inference (rest, database, cache mixed across edges), handling of an external dependency that has no matching registered service (`stripe`), and a shared infra node (`orders-db`) referenced by two upstream callers. Health formats are mixed (`default`, `schema`, `otlp_only`) so depsera's polling and OTLP-only paths both get hit.

## cross-team-fanout

A wide fan-out across four teams designed to surface depsera's cross-team auto-association logic. `api-gateway` (api-team) calls services owned by billing-team, notify-team, and back into api-team (`search-service`), plus a cache in data-team. Three of those services (billing, notify, search) all depend on the same shared `postgres-main` in data-team, so depsera should auto-suggest associations to a single canonical node from three different upstream contexts. `billing-service` also calls an external `sendgrid`. There are no cycles; the graph is a strict DAG. Dep types span rest, grpc, cache, database, and external rest — useful for verifying the priority-chain target resolver from §2.
