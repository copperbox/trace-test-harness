import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeHarness } from './helpers';
import { wouldCreateCycle } from '../../util/cycleDetect';

async function setup() {
  const harness = makeHarness();
  const team = (await request(harness.app).post('/api/teams').send({ name: 't' })).body;
  const a = (
    await request(harness.app).post('/api/services').send({ teamId: team.id, name: 'a' })
  ).body;
  const b = (
    await request(harness.app).post('/api/services').send({ teamId: team.id, name: 'b' })
  ).body;
  const c = (
    await request(harness.app).post('/api/services').send({ teamId: team.id, name: 'c' })
  ).body;
  return { ...harness, a, b, c };
}

describe('dependencies routes', () => {
  it('creates valid internal edge', async () => {
    const { app, a, b } = await setup();
    const res = await request(app)
      .post('/api/dependencies')
      .send({ fromServiceId: a.id, toServiceId: b.id, depType: 'rest' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      fromServiceId: a.id,
      toServiceId: b.id,
      externalName: null,
      depType: 'rest',
    });
  });

  it('creates external edge', async () => {
    const { app, a } = await setup();
    const res = await request(app)
      .post('/api/dependencies')
      .send({ fromServiceId: a.id, externalName: 'stripe', depType: 'rest' });
    expect(res.status).toBe(201);
    expect(res.body.externalName).toBe('stripe');
    expect(res.body.toServiceId).toBeNull();
  });

  it('rejects when neither toServiceId nor externalName provided', async () => {
    const { app, a } = await setup();
    const res = await request(app)
      .post('/api/dependencies')
      .send({ fromServiceId: a.id, depType: 'rest' });
    expect(res.status).toBe(400);
  });

  it('rejects when both toServiceId and externalName provided', async () => {
    const { app, a, b } = await setup();
    const res = await request(app)
      .post('/api/dependencies')
      .send({
        fromServiceId: a.id,
        toServiceId: b.id,
        externalName: 'stripe',
        depType: 'rest',
      });
    expect(res.status).toBe(400);
  });

  it('rejects a cycle', async () => {
    const { app, a, b, c } = await setup();
    // a -> b -> c, then c -> a should cycle
    await request(app)
      .post('/api/dependencies')
      .send({ fromServiceId: a.id, toServiceId: b.id, depType: 'rest' });
    await request(app)
      .post('/api/dependencies')
      .send({ fromServiceId: b.id, toServiceId: c.id, depType: 'rest' });
    const res = await request(app)
      .post('/api/dependencies')
      .send({ fromServiceId: c.id, toServiceId: a.id, depType: 'rest' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/cycle/);
  });

  it('rejects self-loop', async () => {
    const { app, a } = await setup();
    const res = await request(app)
      .post('/api/dependencies')
      .send({ fromServiceId: a.id, toServiceId: a.id, depType: 'rest' });
    expect(res.status).toBe(400);
  });

  it('lists then deletes edge', async () => {
    const { app, a, b } = await setup();
    const created = (
      await request(app)
        .post('/api/dependencies')
        .send({ fromServiceId: a.id, toServiceId: b.id, depType: 'rest' })
    ).body;

    let res = await request(app).get('/api/dependencies');
    expect(res.body).toHaveLength(1);

    res = await request(app).delete(`/api/dependencies/${created.id}`);
    expect(res.status).toBe(200);

    res = await request(app).get('/api/dependencies');
    expect(res.body).toEqual([]);
  });

  it('rejects edges referencing unknown service', async () => {
    const { app, a } = await setup();
    const res = await request(app)
      .post('/api/dependencies')
      .send({ fromServiceId: a.id, toServiceId: 'no-such', depType: 'rest' });
    expect(res.status).toBe(400);
  });
});

describe('cycleDetect util', () => {
  it('returns false for empty graph + non-self edge', () => {
    expect(wouldCreateCycle([], 'a', 'b')).toBe(false);
  });
  it('detects self-loop', () => {
    expect(wouldCreateCycle([], 'a', 'a')).toBe(true);
  });
  it('detects long cycle', () => {
    const edges = [
      { fromServiceId: 'a', toServiceId: 'b' },
      { fromServiceId: 'b', toServiceId: 'c' },
    ];
    expect(wouldCreateCycle(edges, 'c', 'a')).toBe(true);
    expect(wouldCreateCycle(edges, 'c', 'd')).toBe(false);
  });
  it('ignores external edges', () => {
    expect(wouldCreateCycle([], 'a', null)).toBe(false);
  });
});
