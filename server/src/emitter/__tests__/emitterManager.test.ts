import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { EmitterManager } from '../EmitterManager';
import { HostRegistry } from '../../mockServer/HostRegistry';
import { runMigrations } from '../../db/migrations';
import { createTeamsRepo } from '../../db/teamsRepo';
import { createServicesRepo } from '../../db/servicesRepo';
import { createDependenciesRepo } from '../../db/dependenciesRepo';
import type { ToggleState, Service } from '../../db/types';
import type { PushResult } from '../../depseraClient';

const okPush: PushResult = {
  ok: true,
  statusCode: 200,
  responseBody: '{}',
  durationMs: 1,
  payloadBytes: 50,
};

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

interface Fixture {
  db: Database.Database;
  registry: HostRegistry;
  manager: EmitterManager;
  pushTracesFn: ReturnType<typeof vi.fn>;
  pushMetricsFn: ReturnType<typeof vi.fn>;
  serviceId: string;
}

function setupFixture(opts: { healthFormat?: 'default' | 'otlp_only' } = {}): Fixture {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);

  const team = createTeamsRepo(db).create({ name: 't', depsera_api_key: 'dps_x' });
  const svc = createServicesRepo(db).create({
    team_id: team.id,
    name: 'svc',
    health_format: opts.healthFormat ?? 'default',
    toggles: baseToggles,
  });
  const other = createServicesRepo(db).create({
    team_id: team.id,
    name: 'svc-down',
    health_format: 'default',
    toggles: baseToggles,
  });
  createDependenciesRepo(db).create({
    from_service_id: svc.id,
    to_service_id: other.id,
    dep_type: 'rest',
  });

  const registry = new HostRegistry();
  const pushTracesFn = vi.fn().mockResolvedValue(okPush);
  const pushMetricsFn = vi.fn().mockResolvedValue(okPush);
  const manager = new EmitterManager({
    hostRegistry: registry,
    dbProvider: () => db,
    emitterInject: {
      pushTracesFn: pushTracesFn as unknown as typeof import('../../depseraClient').pushTraces,
      pushMetricsFn: pushMetricsFn as unknown as typeof import('../../depseraClient').pushMetrics,
    },
  });

  return { db, registry, manager, pushTracesFn, pushMetricsFn, serviceId: svc.id };
}

const fixtures: Fixture[] = [];

afterEach(async () => {
  while (fixtures.length) {
    const f = fixtures.pop()!;
    try {
      await f.manager.stopAll();
    } catch {
      /* swallow */
    }
    try {
      await f.registry.stopAll();
    } catch {
      /* swallow */
    }
    try {
      f.db.close();
    } catch {
      /* swallow */
    }
  }
});

function track(f: Fixture): Fixture {
  fixtures.push(f);
  return f;
}

describe('EmitterManager.startService', () => {
  it('creates an emitter and ensures a mock host when format != otlp_only', async () => {
    const f = track(setupFixture());
    await f.manager.startService(f.serviceId);
    expect(f.registry.getHost(f.serviceId)).toBeDefined();
    expect(f.manager.get(f.serviceId)?.isRunning()).toBe(true);
    const svc = createServicesRepo(f.db).get(f.serviceId)!;
    expect(svc.is_running).toBe(true);
    await f.manager.stopService(f.serviceId);
  });

  it('does NOT create a mock host when health_format is otlp_only', async () => {
    const f = track(setupFixture({ healthFormat: 'otlp_only' }));
    await f.manager.startService(f.serviceId);
    expect(f.registry.getHost(f.serviceId)).toBeUndefined();
    expect(f.manager.get(f.serviceId)?.isRunning()).toBe(true);
    await f.manager.stopService(f.serviceId);
  });
});

describe('EmitterManager.stopService', () => {
  it('clears both the emitter and the host', async () => {
    const f = track(setupFixture());
    await f.manager.startService(f.serviceId);
    await f.manager.stopService(f.serviceId);
    expect(f.manager.get(f.serviceId)).toBeUndefined();
    expect(f.registry.getHost(f.serviceId)).toBeUndefined();
    const svc = createServicesRepo(f.db).get(f.serviceId)!;
    expect(svc.is_running).toBe(false);
  });
});

describe('EmitterManager.stopAll', () => {
  it('clears every emitter and host', async () => {
    const f = track(setupFixture());
    await f.manager.startService(f.serviceId);
    await f.manager.stopAll();
    expect(f.manager.list()).toEqual([]);
    expect(f.registry.list()).toEqual([]);
  });
});

describe('EmitterManager.updateService', () => {
  it('re-reads from DB and applies new toggles', async () => {
    const f = track(setupFixture());
    await f.manager.startService(f.serviceId);
    const newToggles: ToggleState = { ...baseToggles, error_rate_pct: 100, spans_per_emit: 3 };
    createServicesRepo(f.db).update(f.serviceId, { toggles: newToggles });
    await f.manager.updateService(f.serviceId);
    const emitter = f.manager.get(f.serviceId)!;
    const svc: Service = emitter.getService();
    expect(svc.toggles.error_rate_pct).toBe(100);
    expect(svc.toggles.spans_per_emit).toBe(3);
    await f.manager.stopService(f.serviceId);
  });
});

describe('EmitterManager.runBurst', () => {
  it('runs a one-off burst via the underlying emitter', async () => {
    const f = track(setupFixture());
    const result = await f.manager.runBurst(f.serviceId, { spanCount: 7 });
    expect(result.tracesPushed.spanCount).toBe(7);
    expect(f.pushTracesFn).toHaveBeenCalledTimes(1);
  });
});
