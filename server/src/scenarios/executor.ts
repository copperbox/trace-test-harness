import type Database from 'better-sqlite3';
import { createScenarioRunsRepo } from '../db';
import type { ScenarioLogEntry, ScenarioRun } from '../db/types';
import { AbortError, isAbortError, type EmitterManagerLike, type ScenarioDef } from './types';

interface LiveRun {
  controller: AbortController;
  log: ScenarioLogEntry[];
}

export interface ExecutorDeps {
  db: Database.Database;
  emitterMgr: EmitterManagerLike;
}

export class ScenarioExecutor {
  private live = new Map<string, LiveRun>();
  private readonly deps: ExecutorDeps;

  constructor(deps: ExecutorDeps) {
    this.deps = deps;
  }

  // Kicks off scenario asynchronously and returns immediately with the runId.
  start(
    def: ScenarioDef,
    params: Record<string, unknown> | null,
  ): { runId: string; scenarioKey: string; done: Promise<void> } {
    const repo = createScenarioRunsRepo(this.deps.db);
    const run = repo.create({ scenario_key: def.key, params });
    const controller = new AbortController();
    const log: ScenarioLogEntry[] = [];
    this.live.set(run.id, { controller, log });

    const ctxLog = (event: string, data?: Record<string, unknown>): void => {
      log.push({ at: Date.now(), message: event, data });
    };

    const sleep = (ms: number): Promise<void> =>
      new Promise<void>((resolve, reject) => {
        if (controller.signal.aborted) {
          reject(new AbortError());
          return;
        }
        const t = setTimeout(() => {
          controller.signal.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        const onAbort = (): void => {
          clearTimeout(t);
          reject(new AbortError());
        };
        controller.signal.addEventListener('abort', onAbort, { once: true });
      });

    const done = (async () => {
      try {
        await def.run({
          runId: run.id,
          params: params ?? {},
          emitterMgr: this.deps.emitterMgr,
          db: this.deps.db,
          log: ctxLog,
          signal: controller.signal,
          sleep,
        });
        if (controller.signal.aborted) {
          repo.markEnded(run.id, 'aborted', log);
        } else {
          repo.markEnded(run.id, 'completed', log);
        }
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) {
          repo.markEnded(run.id, 'aborted', log);
        } else {
          const msg = err instanceof Error ? err.message : String(err);
          log.push({ at: Date.now(), message: 'error', data: { message: msg } });
          repo.markEnded(run.id, 'failed', log);
        }
      } finally {
        this.live.delete(run.id);
      }
    })();

    return { runId: run.id, scenarioKey: def.key, done };
  }

  abort(runId: string): { ok: true } {
    const live = this.live.get(runId);
    if (live) live.controller.abort();
    return { ok: true };
  }

  getStatus(runId: string): ScenarioRun | null {
    return createScenarioRunsRepo(this.deps.db).get(runId);
  }

  isLive(runId: string): boolean {
    return this.live.has(runId);
  }
}
