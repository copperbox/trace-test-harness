import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeHarness } from './helpers';
import type { ScenarioRegistryLike } from '../index';

describe('scenarios routes (no registry)', () => {
  it('GET /api/scenarios returns [] when registry missing', async () => {
    const { app } = makeHarness();
    const res = await request(app).get('/api/scenarios');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('POST /api/scenarios/:key/run returns 404 when registry missing', async () => {
    const { app } = makeHarness();
    const res = await request(app).post('/api/scenarios/cascade-failure/run').send({});
    expect(res.status).toBe(404);
  });
});

describe('scenarios routes (with registry)', () => {
  function makeFakeRegistry(): ScenarioRegistryLike & {
    runCalls: Array<{ key: string; params: unknown }>;
    abortCalls: string[];
  } {
    const runCalls: Array<{ key: string; params: unknown }> = [];
    const abortCalls: string[] = [];
    return {
      runCalls,
      abortCalls,
      list() {
        return [
          { key: 'cascade-failure', name: 'Cascade Failure', description: 'd' },
        ];
      },
      run(key, params) {
        runCalls.push({ key, params });
        return { runId: 'run-xyz', scenarioKey: key };
      },
      abort(runId) {
        abortCalls.push(runId);
        return { ok: true };
      },
    };
  }

  it('GET /api/scenarios returns registry list', async () => {
    const reg = makeFakeRegistry();
    const { app } = makeHarness({ scenarioReg: reg });
    const res = await request(app).get('/api/scenarios');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].key).toBe('cascade-failure');
  });

  it('POST run returns 202 with runId; 404 for unknown key', async () => {
    const reg = makeFakeRegistry();
    const { app } = makeHarness({ scenarioReg: reg });

    let res = await request(app)
      .post('/api/scenarios/cascade-failure/run')
      .send({ params: { seed: 's1' } });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ runId: 'run-xyz', scenarioKey: 'cascade-failure' });
    expect(reg.runCalls[0]).toEqual({ key: 'cascade-failure', params: { seed: 's1' } });

    res = await request(app).post('/api/scenarios/unknown/run').send({});
    expect(res.status).toBe(404);
  });

  it('GET runs lists persisted runs; GET single + abort works', async () => {
    const reg = makeFakeRegistry();
    const { app, db } = makeHarness({ scenarioReg: reg });

    // Insert directly via repo to avoid coupling to scenario execution
    const { createScenarioRunsRepo } = await import('../../db');
    const repo = createScenarioRunsRepo(db);
    const run = repo.create({ scenario_key: 'cascade-failure', params: { seed: 'z' } });

    let res = await request(app).get('/api/scenarios/runs');
    expect(res.body).toHaveLength(1);
    expect(res.body[0].scenarioKey).toBe('cascade-failure');

    res = await request(app).get(`/api/scenarios/runs/${run.id}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(run.id);

    res = await request(app).post(`/api/scenarios/runs/${run.id}/abort`);
    expect(res.status).toBe(200);
    expect(reg.abortCalls).toContain(run.id);

    res = await request(app).get(`/api/scenarios/runs/${run.id}`);
    expect(res.body.status).toBe('aborted');
  });

  it('GET unknown run -> 404', async () => {
    const { app } = makeHarness({ scenarioReg: makeFakeRegistry() });
    const res = await request(app).get('/api/scenarios/runs/nope');
    expect(res.status).toBe(404);
  });
});
