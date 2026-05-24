import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '../../db/migrations';
import { ScenarioExecutor } from '../executor';
import type { EmitterManagerLike, ScenarioDef } from '../types';
import { AbortError } from '../types';

function fakeEmitter(): EmitterManagerLike {
  return {
    startService: vi.fn().mockResolvedValue(undefined),
    stopService: vi.fn().mockResolvedValue(undefined),
    updateService: vi.fn().mockResolvedValue(undefined),
    runBurst: vi.fn().mockResolvedValue({ ok: true }),
  };
}

function makeDb(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  return db;
}

describe('ScenarioExecutor.start', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('creates a row and runs the scenario to completion', async () => {
    const exec = new ScenarioExecutor({ db, emitterMgr: fakeEmitter() });
    const def: ScenarioDef = {
      key: 'noop',
      name: 'Noop',
      description: '',
      params: [],
      run: async (ctx) => {
        ctx.log('hello', { x: 1 });
      },
    };
    const { runId, done } = exec.start(def, { p: 1 });
    expect(runId).toBeTruthy();
    await done;
    const status = exec.getStatus(runId)!;
    expect(status.status).toBe('completed');
    expect(status.params).toEqual({ p: 1 });
    expect(status.log).toBeTruthy();
    expect(status.log![0].message).toBe('hello');
    expect(status.log![0].data).toEqual({ x: 1 });
    expect(exec.isLive(runId)).toBe(false);
  });

  it('marks status failed when the scenario throws', async () => {
    const exec = new ScenarioExecutor({ db, emitterMgr: fakeEmitter() });
    const def: ScenarioDef = {
      key: 'boom',
      name: 'Boom',
      description: '',
      params: [],
      run: async () => {
        throw new Error('kaboom');
      },
    };
    const { runId, done } = exec.start(def, null);
    await done;
    const status = exec.getStatus(runId)!;
    expect(status.status).toBe('failed');
    expect(status.log).toBeTruthy();
    const errEvent = status.log!.find((e) => e.message === 'error');
    expect(errEvent?.data?.message).toBe('kaboom');
  });
});

describe('ScenarioExecutor.abort', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('flips the signal; sleep rejects with AbortError; status -> aborted', async () => {
    const exec = new ScenarioExecutor({ db, emitterMgr: fakeEmitter() });
    let observedAbort = false;
    let sleepRejected: unknown = null;
    const def: ScenarioDef = {
      key: 'sleeper',
      name: 'Sleeper',
      description: '',
      params: [],
      run: async (ctx) => {
        try {
          await ctx.sleep(10_000);
        } catch (e) {
          sleepRejected = e;
          observedAbort = ctx.signal.aborted;
          throw e;
        }
      },
    };
    const { runId, done } = exec.start(def, null);
    // Yield to give the scenario a chance to enter sleep
    await new Promise<void>((r) => setImmediate(r));
    exec.abort(runId);
    await done;
    expect(observedAbort).toBe(true);
    expect(sleepRejected).toBeInstanceOf(AbortError);
    const status = exec.getStatus(runId)!;
    expect(status.status).toBe('aborted');
  });

  it('abort on a non-live id is a no-op', () => {
    const exec = new ScenarioExecutor({ db, emitterMgr: fakeEmitter() });
    expect(exec.abort('nope')).toEqual({ ok: true });
  });
});

describe('ScenarioExecutor logging', () => {
  let db: Database.Database;
  beforeEach(() => {
    db = makeDb();
  });
  afterEach(() => db.close());

  it('persists every log event in order', async () => {
    const exec = new ScenarioExecutor({ db, emitterMgr: fakeEmitter() });
    const def: ScenarioDef = {
      key: 'log',
      name: 'Log',
      description: '',
      params: [],
      run: async (ctx) => {
        ctx.log('one');
        ctx.log('two', { v: 2 });
        ctx.log('three');
      },
    };
    const { runId, done } = exec.start(def, null);
    await done;
    const log = exec.getStatus(runId)!.log!;
    expect(log.map((e) => e.message)).toEqual(['one', 'two', 'three']);
  });
});
