import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '../../db/migrations';
import { createTeamsRepo } from '../../db/teamsRepo';
import { createServicesRepo } from '../../db/servicesRepo';
import { createDependenciesRepo } from '../../db/dependenciesRepo';
import { createPushLogRepo } from '../../db/pushLogRepo';
import type { ToggleState, Service, Team } from '../../db/types';

import { cascadeFailure } from '../cascadeFailure';
import { autoDiscoverBurst } from '../autoDiscoverBurst';
import { rateLimitStorm } from '../rateLimitStorm';
import { flapStorm } from '../flapStorm';
import { crossTeamFanout } from '../crossTeamFanout';
import { partialPushDrift } from '../partialPushDrift';
import { schemaMismatch } from '../schemaMismatch';
import type { EmitterManagerLike, ScenarioDef, ScenarioRunContext } from '../types';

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

function makeDb(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  return db;
}

function makeEmitter(): EmitterManagerLike & {
  calls: Array<[string, ...unknown[]]>;
} {
  const calls: Array<[string, ...unknown[]]> = [];
  return {
    calls,
    startService: vi.fn(async (id: string) => {
      calls.push(['startService', id]);
    }),
    stopService: vi.fn(async (id: string) => {
      calls.push(['stopService', id]);
    }),
    updateService: vi.fn(async (id: string) => {
      calls.push(['updateService', id]);
    }),
    runBurst: vi.fn(async (id: string, opts: unknown) => {
      calls.push(['runBurst', id, opts]);
      return { ok: true };
    }),
  } as EmitterManagerLike & { calls: Array<[string, ...unknown[]]> };
}

function makeCtx(
  db: Database.Database,
  emitterMgr: EmitterManagerLike,
  params: Record<string, unknown>,
): { ctx: ScenarioRunContext; logs: Array<{ event: string; data?: unknown }> } {
  const logs: Array<{ event: string; data?: unknown }> = [];
  const controller = new AbortController();
  const ctx: ScenarioRunContext = {
    runId: 'test-run',
    params,
    emitterMgr,
    db,
    log: (event, data) => {
      logs.push({ event, data });
    },
    signal: controller.signal,
    // Fast-forward all sleeps.
    sleep: async () => {
      // resolve immediately
    },
  };
  return { ctx, logs };
}

async function runScenario(
  def: ScenarioDef,
  ctx: ScenarioRunContext,
): Promise<void> {
  await def.run(ctx);
}

function seedTeam(db: Database.Database, name = 'team1'): Team {
  return createTeamsRepo(db).create({ name, depsera_api_key: 'dps_x' });
}

function seedService(
  db: Database.Database,
  teamId: string,
  name: string,
  overrides: Partial<ToggleState> = {},
): Service {
  return createServicesRepo(db).create({
    team_id: teamId,
    name,
    health_format: 'default',
    toggles: { ...baseToggles, ...overrides },
  });
}

describe('cascadeFailure', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('propagates over 3 layers in a chain a->b->c (BFS from c)', async () => {
    const team = seedTeam(db);
    const a = seedService(db, team.id, 'a');
    const b = seedService(db, team.id, 'b');
    const c = seedService(db, team.id, 'c');
    const depsRepo = createDependenciesRepo(db);
    depsRepo.create({ from_service_id: a.id, to_service_id: b.id, dep_type: 'rest' });
    depsRepo.create({ from_service_id: b.id, to_service_id: c.id, dep_type: 'rest' });

    const emitter = makeEmitter();
    const { ctx, logs } = makeCtx(db, emitter, {
      seedServiceId: c.id,
      hopDelayMs: 0,
      severity: 'critical',
    });

    await runScenario(cascadeFailure, ctx);

    const services = createServicesRepo(db);
    expect(services.get(a.id)!.toggles.health_state).toBe('critical');
    expect(services.get(b.id)!.toggles.health_state).toBe('critical');
    expect(services.get(c.id)!.toggles.health_state).toBe('critical');

    const flips = logs.filter((l) => l.event === 'flip');
    expect(flips).toHaveLength(3);
    const hops = flips.map((f) => (f.data as { hop: number }).hop);
    expect(hops).toEqual([0, 1, 2]);

    // Each flip triggers an updateService call
    const updates = emitter.calls.filter((c) => c[0] === 'updateService');
    expect(updates).toHaveLength(3);
  });

  it('honors severity=down', async () => {
    const team = seedTeam(db);
    const s = seedService(db, team.id, 's');
    const emitter = makeEmitter();
    const { ctx } = makeCtx(db, emitter, { seedServiceId: s.id, severity: 'down' });
    await runScenario(cascadeFailure, ctx);
    expect(createServicesRepo(db).get(s.id)!.toggles.health_state).toBe('down');
  });
});

describe('autoDiscoverBurst', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('flips toggles, bursts, then restores for each of N services', async () => {
    const team = seedTeam(db);
    const svcA = seedService(db, team.id, 'a');
    const svcB = seedService(db, team.id, 'b');
    const svcC = seedService(db, team.id, 'c');
    const emitter = makeEmitter();
    const { ctx, logs } = makeCtx(db, emitter, { n: 2 });

    await runScenario(autoDiscoverBurst, ctx);

    expect(emitter.calls.filter((c) => c[0] === 'runBurst')).toHaveLength(2);
    // Each picked service gets flip-on, runBurst, flip-off => 2 updates per service
    const updates = emitter.calls.filter((c) => c[0] === 'updateService');
    expect(updates).toHaveLength(4);
    // Final toggles restored
    const services = createServicesRepo(db);
    for (const s of [svcA, svcB, svcC]) {
      const cur = services.get(s.id)!;
      expect(cur.toggles.unknown_service_name).toBe(false);
      expect(cur.toggles.new_external_dep).toBe(false);
    }
    expect(logs.some((l) => l.event === 'burst')).toBe(true);
  });
});

describe('rateLimitStorm', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('flips force_rate_limit on then off; counts 429s from push_log', async () => {
    const team = seedTeam(db);
    const svc = seedService(db, team.id, 's');
    const emitter = makeEmitter();

    // Stub the storm window with one 429 entry.
    const pushLog = createPushLogRepo(db);
    pushLog.append({
      service_id: svc.id,
      endpoint: '/v1/traces',
      status_code: 429,
      response_body: 'rate limited',
      span_count: 1,
      metric_count: null,
    });

    const { ctx, logs } = makeCtx(db, emitter, {
      serviceId: svc.id,
      durationMs: 0,
    });

    await runScenario(rateLimitStorm, ctx);

    const services = createServicesRepo(db);
    expect(services.get(svc.id)!.toggles.force_rate_limit).toBe(false);
    const events = logs.map((l) => l.event);
    expect(events).toEqual(['storm-on', 'storm-off', 'done']);
    const done = logs.find((l) => l.event === 'done')!;
    expect((done.data as { rateLimitedPushes: number }).rateLimitedPushes).toBe(1);
  });
});

describe('flapStorm', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('flips health_state 5 times with cycles=5', async () => {
    const team = seedTeam(db);
    const svc = seedService(db, team.id, 's');
    const emitter = makeEmitter();
    const { ctx, logs } = makeCtx(db, emitter, {
      serviceId: svc.id,
      cycles: 5,
      periodMs: 0,
    });

    await runScenario(flapStorm, ctx);

    const flips = logs.filter((l) => l.event === 'flip');
    expect(flips).toHaveLength(5);
    const states = flips.map((f) => (f.data as { state: string }).state);
    expect(states).toEqual(['critical', 'ok', 'critical', 'ok', 'critical']);
    expect(emitter.calls.filter((c) => c[0] === 'updateService')).toHaveLength(5);
  });
});

describe('crossTeamFanout', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('bursts root once per cross-team downstream and restores toggles', async () => {
    const teamA = seedTeam(db, 'A');
    const teamB = seedTeam(db, 'B');
    const teamC = seedTeam(db, 'C');
    const root = seedService(db, teamA.id, 'root');
    const sameTeam = seedService(db, teamA.id, 'same');
    const otherB = seedService(db, teamB.id, 'b-svc');
    const otherC = seedService(db, teamC.id, 'c-svc');
    const depsRepo = createDependenciesRepo(db);
    depsRepo.create({ from_service_id: root.id, to_service_id: sameTeam.id, dep_type: 'rest' });
    depsRepo.create({ from_service_id: root.id, to_service_id: otherB.id, dep_type: 'rest' });
    depsRepo.create({ from_service_id: root.id, to_service_id: otherC.id, dep_type: 'rest' });

    const emitter = makeEmitter();
    const { ctx, logs } = makeCtx(db, emitter, {
      rootServiceId: root.id,
      burstSize: 4,
    });

    await runScenario(crossTeamFanout, ctx);

    const bursts = emitter.calls.filter((c) => c[0] === 'runBurst');
    expect(bursts).toHaveLength(2);
    const fanouts = logs.filter((l) => l.event === 'fanout-burst');
    expect(fanouts).toHaveLength(2);
    // Restoration: dep_name_for_match should be back to null
    expect(createServicesRepo(db).get(root.id)!.toggles.dep_name_for_match).toBeNull();
  });
});

describe('partialPushDrift', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('runs full phase then partial phase then restores', async () => {
    const team = seedTeam(db);
    const svc = seedService(db, team.id, 's');
    const emitter = makeEmitter();
    const { ctx, logs } = makeCtx(db, emitter, {
      serviceId: svc.id,
      fullBursts: 2,
      partialBursts: 2,
      gapMs: 0,
    });
    await runScenario(partialPushDrift, ctx);
    const events = logs.map((l) => l.event);
    expect(events).toContain('phase-full');
    expect(events).toContain('phase-partial');
    expect(events).toContain('done');
    expect(logs.filter((l) => l.event === 'full-burst')).toHaveLength(2);
    expect(logs.filter((l) => l.event === 'partial-burst')).toHaveLength(2);
    // Restored
    expect(createServicesRepo(db).get(svc.id)!.toggles.partial_push).toBe(false);
  });
});

describe('schemaMismatch', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('sets bogus custom_metric_names, fires burst, restores', async () => {
    const team = seedTeam(db);
    const svc = seedService(db, team.id, 's');
    const emitter = makeEmitter();
    const { ctx, logs } = makeCtx(db, emitter, { serviceId: svc.id });
    await runScenario(schemaMismatch, ctx);
    const events = logs.map((l) => l.event);
    expect(events).toEqual(['mismatch-on', 'burst', 'done']);
    expect(emitter.calls.filter((c) => c[0] === 'runBurst')).toHaveLength(1);
    expect(createServicesRepo(db).get(svc.id)!.toggles.custom_metric_names).toEqual({});
  });
});
