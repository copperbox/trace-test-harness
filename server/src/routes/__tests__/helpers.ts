import express, { type Express } from 'express';
import Database from 'better-sqlite3';
import { runMigrations } from '../../db';
import { HostRegistry } from '../../mockServer/HostRegistry';
import {
  buildRouteContext,
  registerRoutes,
  type EmitterManagerLike,
  type ScenarioRegistryLike,
} from '../index';

export interface TestHarness {
  app: Express;
  db: Database.Database;
  emitter: FakeEmitterManager;
  scenarioReg: ScenarioRegistryLike | null;
}

export class FakeEmitterManager implements EmitterManagerLike {
  public started: string[] = [];
  public stopped: string[] = [];
  public updated: string[] = [];
  public bursts: Array<{ serviceId: string; opts: unknown }> = [];
  public throwOnNext = false;
  public burstResult: unknown = { spansPushed: 3, metricsPushed: 1 };

  async startService(id: string): Promise<void> {
    if (this.throwOnNext) {
      this.throwOnNext = false;
      throw new Error('forced');
    }
    this.started.push(id);
  }
  async stopService(id: string): Promise<void> {
    this.stopped.push(id);
  }
  async updateService(id: string): Promise<void> {
    this.updated.push(id);
  }
  async runBurst(
    serviceId: string,
    opts: { spanCount: number; overrideToggles?: Record<string, unknown> },
  ): Promise<unknown> {
    this.bursts.push({ serviceId, opts });
    return this.burstResult;
  }
}

export interface MakeHarnessOpts {
  withEmitter?: boolean;
  scenarioReg?: ScenarioRegistryLike | null;
}

export function makeHarness(opts: MakeHarnessOpts = {}): TestHarness {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);

  const emitter = new FakeEmitterManager();
  const hostRegistry = new HostRegistry();
  const ctx = buildRouteContext(db, {
    emitterManager: opts.withEmitter === false ? null : emitter,
    scenarioRegistry: opts.scenarioReg ?? null,
    hostRegistry,
  });

  const app = express();
  app.use(express.json({ limit: '4mb' }));
  registerRoutes(app, db, { ctx });

  return { app, db, emitter, scenarioReg: opts.scenarioReg ?? null };
}
