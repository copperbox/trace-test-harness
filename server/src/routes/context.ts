// Per-request route context. Centralises wiring so tests can inject fakes.
//
// Emitter manager is loaded lazily — Workstream F may not be merged yet.
// Routes that need it call `getEmitterManager(ctx)`, which returns null when
// the module is missing. Callers translate `null` to a 503.

import type Database from 'better-sqlite3';
import {
  createTeamsRepo,
  createServicesRepo,
  createDependenciesRepo,
  createScenarioRunsRepo,
  createPushLogRepo,
  createSettingsRepo,
  type TeamsRepo,
  type ServicesRepo,
  type DependenciesRepo,
  type ScenarioRunsRepo,
  type PushLogRepo,
  type SettingsRepo,
} from '../db';
import type { HostRegistry } from '../mockServer';
import { getHostRegistry } from '../mockServer';

export interface EmitterManagerLike {
  startService(id: string): Promise<void> | void;
  stopService(id: string): Promise<void> | void;
  updateService(id: string): Promise<void> | void;
  runBurst(
    serviceId: string,
    opts: { spanCount: number; overrideToggles?: Record<string, unknown> },
  ): Promise<unknown> | unknown;
}

export interface ScenarioRegistryLike {
  list(): Array<{ key: string; name: string; description?: string }>;
  run(
    key: string,
    params: Record<string, unknown> | null,
  ): Promise<{ runId: string; scenarioKey: string }> | { runId: string; scenarioKey: string };
  abort(runId: string): Promise<{ ok: true }> | { ok: true };
}

export interface RouteContext {
  db: Database.Database;
  teams: TeamsRepo;
  services: ServicesRepo;
  dependencies: DependenciesRepo;
  scenarioRuns: ScenarioRunsRepo;
  pushLog: PushLogRepo;
  settings: SettingsRepo;
  hostRegistry: HostRegistry;
  getEmitterManager(): Promise<EmitterManagerLike | null>;
  getScenarioRegistry(): Promise<ScenarioRegistryLike | null>;
}

export interface BuildContextOverrides {
  emitterManager?: EmitterManagerLike | null;
  scenarioRegistry?: ScenarioRegistryLike | null;
  hostRegistry?: HostRegistry;
}

export function buildRouteContext(
  db: Database.Database,
  overrides: BuildContextOverrides = {},
): RouteContext {
  const hostRegistry = overrides.hostRegistry ?? getHostRegistry();
  let cachedEmitter: EmitterManagerLike | null | undefined = overrides.emitterManager;
  let cachedScenario: ScenarioRegistryLike | null | undefined = overrides.scenarioRegistry;
  return {
    db,
    teams: createTeamsRepo(db),
    services: createServicesRepo(db),
    dependencies: createDependenciesRepo(db),
    scenarioRuns: createScenarioRunsRepo(db),
    pushLog: createPushLogRepo(db),
    settings: createSettingsRepo(db),
    hostRegistry,
    async getEmitterManager() {
      if (cachedEmitter !== undefined) return cachedEmitter;
      try {
        // Lazy-load Workstream F. If it isn't merged, this throws and we return null.
        const mod: unknown = await import('../emitter');
        const m = mod as { getEmitterManager?: () => EmitterManagerLike };
        if (m && typeof m.getEmitterManager === 'function') {
          cachedEmitter = m.getEmitterManager();
        } else {
          cachedEmitter = null;
        }
      } catch {
        cachedEmitter = null;
      }
      return cachedEmitter;
    },
    async getScenarioRegistry() {
      if (cachedScenario !== undefined) return cachedScenario;
      try {
        // Workstream H. Fall through to null if not merged.
        const mod: unknown = await import('../scenarios');
        const m = mod as { getScenarioRegistry?: () => ScenarioRegistryLike };
        if (m && typeof m.getScenarioRegistry === 'function') {
          cachedScenario = m.getScenarioRegistry();
        } else {
          cachedScenario = null;
        }
      } catch {
        cachedScenario = null;
      }
      return cachedScenario;
    },
  };
}
