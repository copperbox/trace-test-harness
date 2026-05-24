import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { ZodError } from 'zod';
import { runMigrations } from '../migrations';
import { createTeamsRepo } from '../teamsRepo';
import { createServicesRepo } from '../servicesRepo';
import { createDependenciesRepo } from '../dependenciesRepo';
import { createScenarioRunsRepo } from '../scenarioRunsRepo';
import { createPushLogRepo } from '../pushLogRepo';
import type { ToggleState, SchemaConfig } from '../types';

function fresh(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  return db;
}

const baseToggles: ToggleState = {
  health_state: 'ok',
  circuit_breaker_force_open: false,
  skipped_deps: [],
  latency_profile: 'baseline',
  latency_unit: 'ms',
  histogram_enabled: false,
  error_rate_pct: 0,
  error_5xx_pct: 0,
  error_4xx_pct: 0,
  span_kinds: { SERVER: 1, CLIENT: 1, PRODUCER: 0, CONSUMER: 0, INTERNAL: 0 },
  attribute_groups: ['http'],
  structured_attrs: false,
  unknown_service_name: false,
  new_external_dep: false,
  dep_name_for_match: null,
  custom_metric_names: {},
  partial_push: false,
  spans_per_emit: 5,
  force_rate_limit: false,
};

describe('migrations', () => {
  it('runs cleanly on a fresh DB', () => {
    const db = new Database(':memory:');
    const result = runMigrations(db);
    expect(result.applied).toBe(2);
    expect(result.versions).toEqual([1, 2]);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const names = tables.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        '_migrations',
        'teams',
        'services',
        'dependencies',
        'scenario_runs',
        'push_log',
      ]),
    );
  });

  it('is idempotent', () => {
    const db = new Database(':memory:');
    runMigrations(db);
    const second = runMigrations(db);
    expect(second.applied).toBe(0);
  });
});

describe('teamsRepo', () => {
  let db: Database.Database;
  let repo: ReturnType<typeof createTeamsRepo>;

  beforeEach(() => {
    db = fresh();
    repo = createTeamsRepo(db);
  });

  it('creates and returns a team with generated id', () => {
    const team = repo.create({ name: 'edge', notes: 'top-of-stack' });
    expect(team.id).toMatch(/^.{12}$/);
    expect(team.name).toBe('edge');
    expect(team.depsera_api_key).toBeNull();
    expect(team.notes).toBe('top-of-stack');
  });

  it('lists, gets, updates, deletes, and sets api key', () => {
    const a = repo.create({ name: 'a' });
    const b = repo.create({ name: 'b' });
    expect(repo.list().map((t) => t.name)).toEqual(['a', 'b']);
    expect(repo.get(a.id)?.name).toBe('a');

    const updated = repo.update(a.id, { notes: 'changed' });
    expect(updated?.notes).toBe('changed');

    const keyed = repo.setApiKey(b.id, 'dps_secret');
    expect(keyed?.depsera_api_key).toBe('dps_secret');

    expect(repo.delete(a.id)).toBe(true);
    expect(repo.get(a.id)).toBeNull();
  });

  it('throws ZodError on bad input', () => {
    expect(() => repo.create({ name: '' } as unknown as { name: string })).toThrow(ZodError);
  });
});

describe('servicesRepo', () => {
  let db: Database.Database;
  let teams: ReturnType<typeof createTeamsRepo>;
  let services: ReturnType<typeof createServicesRepo>;

  beforeEach(() => {
    db = fresh();
    teams = createTeamsRepo(db);
    services = createServicesRepo(db);
  });

  it('inserts every column and round-trips JSON', () => {
    const team = teams.create({ name: 'edge' });
    const schemaCfg: SchemaConfig = { metric_mappings: { foo: 'bar' } };
    const svc = services.create({
      team_id: team.id,
      name: 'frontend',
      http_port: 4100,
      health_format: 'schema',
      schema_config: schemaCfg,
      is_running: true,
      emit_interval_ms: 2500,
      toggles: baseToggles,
    });
    expect(svc.id).toMatch(/^.{12}$/);
    expect(svc.team_id).toBe(team.id);
    expect(svc.http_port).toBe(4100);
    expect(svc.health_format).toBe('schema');
    expect(svc.schema_config).toEqual(schemaCfg);
    expect(svc.is_running).toBe(true);
    expect(svc.emit_interval_ms).toBe(2500);
    expect(svc.toggles).toEqual(baseToggles);

    const fetched = services.get(svc.id);
    expect(fetched?.toggles.span_kinds.SERVER).toBe(1);
  });

  it('lists with optional teamId filter', () => {
    const t1 = teams.create({ name: 't1' });
    const t2 = teams.create({ name: 't2' });
    services.create({
      team_id: t1.id,
      name: 's1',
      health_format: 'default',
      toggles: baseToggles,
    });
    services.create({
      team_id: t2.id,
      name: 's2',
      health_format: 'default',
      toggles: baseToggles,
    });
    expect(services.list().length).toBe(2);
    expect(services.list({ teamId: t1.id }).map((s) => s.name)).toEqual(['s1']);
  });

  it('updates partial fields including toggles and schema_config', () => {
    const team = teams.create({ name: 'edge' });
    const svc = services.create({
      team_id: team.id,
      name: 's',
      health_format: 'default',
      toggles: baseToggles,
    });
    const newToggles: ToggleState = { ...baseToggles, health_state: 'critical', error_rate_pct: 50 };
    const updated = services.update(svc.id, { toggles: newToggles, http_port: 4200 });
    expect(updated?.toggles.health_state).toBe('critical');
    expect(updated?.toggles.error_rate_pct).toBe(50);
    expect(updated?.http_port).toBe(4200);

    services.update(svc.id, { schema_config: { x: 1 } });
    expect(services.get(svc.id)?.schema_config).toEqual({ x: 1 });
    services.update(svc.id, { schema_config: null });
    expect(services.get(svc.id)?.schema_config).toBeNull();
  });

  it('setRunning flips boolean', () => {
    const team = teams.create({ name: 'edge' });
    const svc = services.create({
      team_id: team.id,
      name: 's',
      health_format: 'default',
      toggles: baseToggles,
    });
    expect(svc.is_running).toBe(false);
    const r = services.setRunning(svc.id, true);
    expect(r?.is_running).toBe(true);
  });

  it('enforces foreign keys: cannot create with missing team', () => {
    expect(() =>
      services.create({
        team_id: 'nope',
        name: 's',
        health_format: 'default',
        toggles: baseToggles,
      }),
    ).toThrow(/FOREIGN KEY/i);
  });

  it('enforces foreign keys: deleting a team with services fails', () => {
    const team = teams.create({ name: 'edge' });
    services.create({
      team_id: team.id,
      name: 's',
      health_format: 'default',
      toggles: baseToggles,
    });
    expect(() => teams.delete(team.id)).toThrow(/FOREIGN KEY/i);
  });
});

describe('dependenciesRepo', () => {
  let db: Database.Database;
  let teams: ReturnType<typeof createTeamsRepo>;
  let services: ReturnType<typeof createServicesRepo>;
  let deps: ReturnType<typeof createDependenciesRepo>;

  beforeEach(() => {
    db = fresh();
    teams = createTeamsRepo(db);
    services = createServicesRepo(db);
    deps = createDependenciesRepo(db);
  });

  it('creates internal and external deps, lists, deletes', () => {
    const team = teams.create({ name: 't' });
    const a = services.create({
      team_id: team.id,
      name: 'a',
      health_format: 'default',
      toggles: baseToggles,
    });
    const b = services.create({
      team_id: team.id,
      name: 'b',
      health_format: 'default',
      toggles: baseToggles,
    });

    const d1 = deps.create({
      from_service_id: a.id,
      to_service_id: b.id,
      dep_type: 'rest',
      attrs: { 'http.method': 'GET', 'peer.service': 'b' },
    });
    expect(d1.attrs).toEqual({ 'http.method': 'GET', 'peer.service': 'b' });
    expect(d1.to_service_id).toBe(b.id);

    const d2 = deps.create({
      from_service_id: a.id,
      external_name: 'stripe',
      dep_type: 'rest',
    });
    expect(d2.to_service_id).toBeNull();
    expect(d2.external_name).toBe('stripe');

    expect(deps.list({ fromServiceId: a.id }).length).toBe(2);
    expect(deps.list({ toServiceId: b.id }).length).toBe(1);
    expect(deps.list().length).toBe(2);

    expect(deps.delete(d1.id)).toBe(true);
    expect(deps.get(d1.id)).toBeNull();
  });
});

describe('scenarioRunsRepo', () => {
  let db: Database.Database;
  let runs: ReturnType<typeof createScenarioRunsRepo>;

  beforeEach(() => {
    db = fresh();
    runs = createScenarioRunsRepo(db);
  });

  it('creates a running scenario, then marks ended with log', () => {
    const run = runs.create({ scenario_key: 'cascade-failure', params: { seed: 'svc-1' } });
    expect(run.scenario_key).toBe('cascade-failure');
    expect(run.status).toBe('running');
    expect(run.ended_at).toBeNull();
    expect(run.params).toEqual({ seed: 'svc-1' });

    const ended = runs.markEnded(run.id, 'completed', [
      { at: Date.now(), message: 'flipped svc-1 to critical' },
    ]);
    expect(ended?.status).toBe('completed');
    expect(ended?.ended_at).toBeGreaterThan(0);
    expect(ended?.log?.[0].message).toContain('flipped');
  });

  it('lists newest first', async () => {
    const r1 = runs.create({ scenario_key: 'a' });
    await new Promise((r) => setTimeout(r, 5));
    const r2 = runs.create({ scenario_key: 'b' });
    const list = runs.list({ limit: 10 });
    expect(list[0].id).toBe(r2.id);
    expect(list[1].id).toBe(r1.id);
  });
});

describe('pushLogRepo', () => {
  let db: Database.Database;
  let pushes: ReturnType<typeof createPushLogRepo>;

  beforeEach(() => {
    db = fresh();
    pushes = createPushLogRepo(db);
  });

  it('appends entries with auto timestamp', () => {
    const e = pushes.append({
      service_id: 's1',
      endpoint: '/v1/traces',
      status_code: 200,
      response_body: '{}',
      span_count: 10,
      metric_count: null,
    });
    expect(e.id).toBeGreaterThan(0);
    expect(e.emitted_at).toBeGreaterThan(0);
    expect(e.endpoint).toBe('/v1/traces');
  });

  it('tail returns newest first', async () => {
    pushes.append({
      service_id: 's1',
      endpoint: '/v1/traces',
      status_code: 200,
      response_body: null,
      span_count: 1,
      metric_count: null,
    });
    await new Promise((r) => setTimeout(r, 5));
    pushes.append({
      service_id: 's1',
      endpoint: '/v1/metrics',
      status_code: 200,
      response_body: null,
      span_count: null,
      metric_count: 3,
    });
    await new Promise((r) => setTimeout(r, 5));
    const third = pushes.append({
      service_id: 's2',
      endpoint: '/v1/traces',
      status_code: 429,
      response_body: 'rate limited',
      span_count: 50,
      metric_count: null,
    });

    const tail = pushes.tail(3);
    expect(tail.length).toBe(3);
    expect(tail[0].id).toBe(third.id);
    expect(tail[0].status_code).toBe(429);
  });

  it('listForService filters by service id', () => {
    pushes.append({
      service_id: 's1',
      endpoint: '/v1/traces',
      status_code: 200,
      response_body: null,
      span_count: 1,
      metric_count: null,
    });
    pushes.append({
      service_id: 's2',
      endpoint: '/v1/traces',
      status_code: 200,
      response_body: null,
      span_count: 1,
      metric_count: null,
    });
    const s1Only = pushes.listForService('s1', 10);
    expect(s1Only.length).toBe(1);
    expect(s1Only[0].service_id).toBe('s1');
  });
});
