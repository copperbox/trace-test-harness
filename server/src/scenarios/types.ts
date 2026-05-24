import type Database from 'better-sqlite3';
import type { EmitterManager } from '../emitter';

export type ScenarioParamKind = 'serviceId' | 'number' | 'string' | 'boolean';

export interface ScenarioParam {
  key: string;
  label: string;
  kind: ScenarioParamKind;
  default?: unknown;
  description?: string;
}

export interface ScenarioRunContext {
  runId: string;
  params: Record<string, unknown>;
  emitterMgr: EmitterManagerLike;
  db: Database.Database;
  log: (event: string, data?: Record<string, unknown>) => void;
  signal: AbortSignal;
  sleep: (ms: number) => Promise<void>;
}

export interface ScenarioDef {
  key: string;
  name: string;
  description: string;
  params: ScenarioParam[];
  run: (ctx: ScenarioRunContext) => Promise<void>;
}

export interface ScenarioSummary {
  key: string;
  name: string;
  description: string;
  params: ScenarioParam[];
}

// Minimal interface we need from emitter manager. Lets tests pass a fake.
export interface EmitterManagerLike {
  startService(id: string): Promise<void> | void;
  stopService(id: string): Promise<void> | void;
  updateService(id: string): Promise<void> | void;
  runBurst(
    serviceId: string,
    opts: { spanCount: number; overrideToggles?: Record<string, unknown> },
  ): Promise<unknown> | unknown;
}

export class AbortError extends Error {
  constructor(message = 'aborted') {
    super(message);
    this.name = 'AbortError';
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

// Real EmitterManager satisfies the like-interface.
export type _CheckEmitterCompat = EmitterManager extends EmitterManagerLike ? true : false;
