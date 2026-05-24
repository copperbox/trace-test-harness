import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeHarness } from './helpers';

async function makeTeam(app: import('express').Express): Promise<string> {
  const res = await request(app).post('/api/teams').send({ name: 'svc-team' });
  return res.body.id as string;
}

describe('services routes', () => {
  it('lists empty, creates with auto-port, then GETs single', async () => {
    const { app } = makeHarness();
    const teamId = await makeTeam(app);

    let res = await request(app).get('/api/services');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);

    res = await request(app)
      .post('/api/services')
      .send({ teamId, name: 'orders', healthFormat: 'default' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      teamId,
      name: 'orders',
      healthFormat: 'default',
      isRunning: false,
      emitIntervalMs: 5000,
    });
    expect(typeof res.body.httpPort).toBe('number');
    expect(res.body.httpPort).toBeGreaterThanOrEqual(4100);
    expect(res.body.httpPort).toBeLessThanOrEqual(4199);

    const id = res.body.id as string;
    res = await request(app).get(`/api/services/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(id);
  });

  it('otlp_only service gets null port', async () => {
    const { app } = makeHarness();
    const teamId = await makeTeam(app);

    const res = await request(app)
      .post('/api/services')
      .send({ teamId, name: 'silent', healthFormat: 'otlp_only' });
    expect(res.status).toBe(201);
    expect(res.body.httpPort).toBeNull();
  });

  it('creating a service for an unknown team returns 400', async () => {
    const { app } = makeHarness();
    const res = await request(app)
      .post('/api/services')
      .send({ teamId: 'no-such-team', name: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/team not found/);
  });

  it('PATCH updates name and healthFormat', async () => {
    const { app } = makeHarness();
    const teamId = await makeTeam(app);
    const svc = (
      await request(app).post('/api/services').send({ teamId, name: 'a' })
    ).body;

    const res = await request(app)
      .patch(`/api/services/${svc.id}`)
      .send({ name: 'a2', healthFormat: 'prometheus' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('a2');
    expect(res.body.healthFormat).toBe('prometheus');
  });

  it('PATCH with unknown team returns 400', async () => {
    const { app } = makeHarness();
    const teamId = await makeTeam(app);
    const svc = (
      await request(app).post('/api/services').send({ teamId, name: 'a' })
    ).body;
    const res = await request(app)
      .patch(`/api/services/${svc.id}`)
      .send({ teamId: 'no-such' });
    expect(res.status).toBe(400);
  });

  it('DELETE service rejects when dependencies reference it', async () => {
    const { app } = makeHarness();
    const teamId = await makeTeam(app);
    const a = (await request(app).post('/api/services').send({ teamId, name: 'a' })).body;
    const b = (await request(app).post('/api/services').send({ teamId, name: 'b' })).body;
    await request(app)
      .post('/api/dependencies')
      .send({ fromServiceId: a.id, toServiceId: b.id, depType: 'rest' });

    const res = await request(app).delete(`/api/services/${a.id}`);
    expect(res.status).toBe(400);
  });

  it('DELETE service ok when no edges', async () => {
    const { app } = makeHarness();
    const teamId = await makeTeam(app);
    const s = (
      await request(app).post('/api/services').send({ teamId, name: 'lonely' })
    ).body;
    const res = await request(app).delete(`/api/services/${s.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('toggles: GET returns defaults, PUT merges and persists', async () => {
    const { app } = makeHarness();
    const teamId = await makeTeam(app);
    const svc = (
      await request(app).post('/api/services').send({ teamId, name: 't' })
    ).body;

    let res = await request(app).get(`/api/services/${svc.id}/toggles`);
    expect(res.status).toBe(200);
    expect(res.body.health_state).toBe('ok');
    expect(res.body.error_rate_pct).toBe(0);

    res = await request(app)
      .put(`/api/services/${svc.id}/toggles`)
      .send({ error_rate_pct: 25, health_state: 'warn' });
    expect(res.status).toBe(200);
    expect(res.body.error_rate_pct).toBe(25);
    expect(res.body.health_state).toBe('warn');
    expect(res.body.latency_profile).toBe('baseline'); // unchanged

    res = await request(app).get(`/api/services/${svc.id}/toggles`);
    expect(res.body.error_rate_pct).toBe(25);
  });

  it('toggles: PUT for running service triggers emitter updateService', async () => {
    const { app, db, emitter } = makeHarness();
    const teamId = await makeTeam(app);
    const svc = (
      await request(app).post('/api/services').send({ teamId, name: 't' })
    ).body;

    // Mark running directly in db (skipping the lifecycle round-trip).
    db.prepare('UPDATE services SET is_running = 1 WHERE id = ?').run(svc.id);

    await request(app)
      .put(`/api/services/${svc.id}/toggles`)
      .send({ error_rate_pct: 10 });
    expect(emitter.updated).toContain(svc.id);
  });

  it('lifecycle: start/stop/burst call emitter manager', async () => {
    const { app, emitter } = makeHarness();
    const teamId = await makeTeam(app);
    const svc = (
      await request(app).post('/api/services').send({ teamId, name: 'l' })
    ).body;

    let res = await request(app).post(`/api/services/${svc.id}/start`);
    expect(res.status).toBe(200);
    expect(emitter.started).toContain(svc.id);

    res = await request(app).post(`/api/services/${svc.id}/stop`);
    expect(res.status).toBe(200);
    expect(emitter.stopped).toContain(svc.id);

    res = await request(app)
      .post(`/api/services/${svc.id}/burst`)
      .send({ spanCount: 7 });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.tickResult).toBeDefined();
    expect(emitter.bursts).toHaveLength(1);
    expect(emitter.bursts[0]!.opts).toMatchObject({ spanCount: 7 });
  });

  it('lifecycle: 503 when emitter manager unavailable', async () => {
    const { app } = makeHarness({ withEmitter: false });
    const teamId = await makeTeam(app);
    const svc = (
      await request(app).post('/api/services').send({ teamId, name: 'x' })
    ).body;

    const res = await request(app).post(`/api/services/${svc.id}/start`);
    expect(res.status).toBe(503);
  });

  it('start-all starts all stopped services and skips already-running', async () => {
    const { app, db, emitter } = makeHarness();
    const teamId = await makeTeam(app);
    const a = (await request(app).post('/api/services').send({ teamId, name: 'a' })).body;
    const b = (await request(app).post('/api/services').send({ teamId, name: 'b' })).body;
    db.prepare('UPDATE services SET is_running = 1 WHERE id = ?').run(b.id);

    const res = await request(app).post('/api/services/start-all');
    expect(res.status).toBe(200);
    expect(res.body.started).toEqual([a.id]);
    expect(res.body.skipped).toEqual([b.id]);
    expect(res.body.errors).toEqual([]);
    expect(emitter.started).toEqual([a.id]);
  });

  it('start-all reports per-service errors and continues', async () => {
    const { app, emitter } = makeHarness();
    const teamId = await makeTeam(app);
    const a = (await request(app).post('/api/services').send({ teamId, name: 'a' })).body;
    const b = (await request(app).post('/api/services').send({ teamId, name: 'b' })).body;
    emitter.throwOnNext = true;

    const res = await request(app).post('/api/services/start-all');
    expect(res.status).toBe(200);
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.errors[0].id).toBe(a.id);
    expect(res.body.started).toEqual([b.id]);
  });

  it('stop-all stops all running services and skips stopped', async () => {
    const { app, db, emitter } = makeHarness();
    const teamId = await makeTeam(app);
    const a = (await request(app).post('/api/services').send({ teamId, name: 'a' })).body;
    const b = (await request(app).post('/api/services').send({ teamId, name: 'b' })).body;
    db.prepare('UPDATE services SET is_running = 1 WHERE id IN (?, ?)').run(a.id, b.id);

    const res = await request(app).post('/api/services/stop-all');
    expect(res.status).toBe(200);
    expect(res.body.stopped.sort()).toEqual([a.id, b.id].sort());
    expect(res.body.skipped).toEqual([]);
    expect(emitter.stopped.sort()).toEqual([a.id, b.id].sort());
  });

  it('start-all/stop-all return 503 when emitter manager unavailable', async () => {
    const { app } = makeHarness({ withEmitter: false });
    expect((await request(app).post('/api/services/start-all')).status).toBe(503);
    expect((await request(app).post('/api/services/stop-all')).status).toBe(503);
  });
});
