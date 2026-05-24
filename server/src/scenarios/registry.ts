import type Database from 'better-sqlite3';
import { getDb } from '../db';
import { getEmitterManager } from '../emitter';
import { ScenarioExecutor } from './executor';
import type { EmitterManagerLike, ScenarioDef, ScenarioSummary } from './types';

import { cascadeFailure } from './cascadeFailure';
import { autoDiscoverBurst } from './autoDiscoverBurst';
import { rateLimitStorm } from './rateLimitStorm';
import { flapStorm } from './flapStorm';
import { crossTeamFanout } from './crossTeamFanout';
import { partialPushDrift } from './partialPushDrift';
import { schemaMismatch } from './schemaMismatch';

const DEFS: ScenarioDef[] = [
  cascadeFailure,
  autoDiscoverBurst,
  rateLimitStorm,
  flapStorm,
  crossTeamFanout,
  partialPushDrift,
  schemaMismatch,
];

export interface ScenarioRegistry {
  list(): ScenarioSummary[];
  get(key: string): ScenarioDef | undefined;
  getExecutor(): ScenarioExecutor;
  run(
    key: string,
    params: Record<string, unknown> | null,
  ): { runId: string; scenarioKey: string };
  abort(runId: string): { ok: true };
}

export interface RegistryDeps {
  db?: Database.Database;
  emitterMgr?: EmitterManagerLike;
  defs?: ScenarioDef[];
}

export function createScenarioRegistry(deps: RegistryDeps = {}): ScenarioRegistry {
  const db = deps.db ?? getDb();
  const emitterMgr = deps.emitterMgr ?? getEmitterManager();
  const defs = deps.defs ?? DEFS;
  const byKey = new Map<string, ScenarioDef>(defs.map((d) => [d.key, d]));
  const executor = new ScenarioExecutor({ db, emitterMgr });

  return {
    list(): ScenarioSummary[] {
      return defs.map((d) => ({
        key: d.key,
        name: d.name,
        description: d.description,
        params: d.params,
      }));
    },
    get(key: string): ScenarioDef | undefined {
      return byKey.get(key);
    },
    getExecutor(): ScenarioExecutor {
      return executor;
    },
    run(key, params) {
      const def = byKey.get(key);
      if (!def) throw new Error(`scenario not found: ${key}`);
      const { runId, scenarioKey } = executor.start(def, params);
      return { runId, scenarioKey };
    },
    abort(runId) {
      return executor.abort(runId);
    },
  };
}

let singleton: ScenarioRegistry | null = null;

export function getScenarioRegistry(): ScenarioRegistry {
  if (!singleton) singleton = createScenarioRegistry();
  return singleton;
}

export function __resetScenarioRegistryForTests(): void {
  singleton = null;
}
