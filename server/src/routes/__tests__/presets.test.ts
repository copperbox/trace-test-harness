import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeHarness } from './helpers';

describe('presets routes', () => {
  it('GET /api/presets lists available presets', async () => {
    const { app } = makeHarness();
    const res = await request(app).get('/api/presets');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    const keys = res.body.map((p: { key: string }) => p.key);
    expect(keys).toContain('single-service');
  });

  it('POST /api/presets/single-service/load wipes + populates DB', async () => {
    const { app } = makeHarness();

    // Pre-populate something that should be wiped.
    const t = (await request(app).post('/api/teams').send({ name: 'doomed' })).body;
    await request(app).post('/api/services').send({ teamId: t.id, name: 'doomed-svc' });

    const res = await request(app).post('/api/presets/single-service/load');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });

    const services = (await request(app).get('/api/services')).body;
    expect(services).toHaveLength(1);
    expect(services[0]).toMatchObject({ name: 'solo-app', isRunning: false });

    const teams = (await request(app).get('/api/teams')).body;
    expect(teams).toHaveLength(1);
    expect(teams[0].name).toBe('solo-team');
  });

  it('POST /api/presets/missing/load -> 500', async () => {
    const { app } = makeHarness();
    const res = await request(app).post('/api/presets/no-such-preset/load');
    expect(res.status).toBe(500);
    expect(res.body.error).toMatch(/not found/i);
  });
});
