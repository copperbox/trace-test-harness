import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeHarness } from './helpers';

describe('teams routes', () => {
  it('creates, lists, updates, deletes a team', async () => {
    const { app } = makeHarness();

    let res = await request(app).get('/api/teams');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);

    res = await request(app)
      .post('/api/teams')
      .send({ name: 'edge-team', notes: 'hello' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'edge-team',
      notes: 'hello',
      hasApiKey: false,
      apiKeyHint: null,
    });
    const id = res.body.id as string;
    expect(id).toBeTruthy();

    res = await request(app).get('/api/teams');
    expect(res.body).toHaveLength(1);

    res = await request(app).patch(`/api/teams/${id}`).send({ name: 'edge-renamed' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('edge-renamed');

    res = await request(app).delete(`/api/teams/${id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });

    res = await request(app).get('/api/teams');
    expect(res.body).toEqual([]);
  });

  it('rejects POST without name', async () => {
    const { app } = makeHarness();
    const res = await request(app).post('/api/teams').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('PATCH and DELETE on missing team return 404', async () => {
    const { app } = makeHarness();
    let res = await request(app).patch('/api/teams/nope').send({ name: 'x' });
    expect(res.status).toBe(404);
    res = await request(app).delete('/api/teams/nope');
    expect(res.status).toBe(404);
  });

  it('PUT api-key sets hasApiKey + masked hint, never returns raw key', async () => {
    const { app } = makeHarness();
    const team = (await request(app).post('/api/teams').send({ name: 'k-team' })).body;

    const raw = 'dps_supersecret_abcd1234';
    const res = await request(app)
      .put(`/api/teams/${team.id}/api-key`)
      .send({ apiKey: raw });
    expect(res.status).toBe(200);
    expect(res.body.hasApiKey).toBe(true);
    expect(res.body.apiKeyHint).toBe('dps_••••1234');

    const body = JSON.stringify(res.body);
    expect(body).not.toContain(raw);
    expect(body).not.toContain('supersecret');

    // list shouldn't leak it either
    const listRes = await request(app).get('/api/teams');
    expect(JSON.stringify(listRes.body)).not.toContain('supersecret');
  });

  it('DELETE api-key clears it', async () => {
    const { app } = makeHarness();
    const team = (await request(app).post('/api/teams').send({ name: 'k2' })).body;
    await request(app).put(`/api/teams/${team.id}/api-key`).send({ apiKey: 'dps_xy_wxyz' });

    const res = await request(app).delete(`/api/teams/${team.id}/api-key`);
    expect(res.status).toBe(200);
    expect(res.body.hasApiKey).toBe(false);
    expect(res.body.apiKeyHint).toBeNull();
  });

  it('PUT api-key on missing team -> 404', async () => {
    const { app } = makeHarness();
    const res = await request(app)
      .put('/api/teams/nope/api-key')
      .send({ apiKey: 'dps_test_zzzz' });
    expect(res.status).toBe(404);
  });
});
