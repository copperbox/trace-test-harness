import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeHarness } from './helpers';
import { createPushLogRepo } from '../../db';

describe('activity routes', () => {
  it('GET /api/activity returns rows newest-first', async () => {
    const { app, db } = makeHarness();
    const repo = createPushLogRepo(db);
    repo.append({
      service_id: 's1',
      endpoint: '/v1/traces',
      status_code: 200,
      response_body: 'ok',
      span_count: 3,
      metric_count: null,
    });
    // ensure distinct emitted_at ordering
    await new Promise((r) => setTimeout(r, 5));
    repo.append({
      service_id: 's2',
      endpoint: '/v1/metrics',
      status_code: 429,
      response_body: 'rate',
      span_count: null,
      metric_count: 1,
    });

    const res = await request(app).get('/api/activity');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toMatchObject({
      serviceId: 's2',
      endpoint: '/v1/metrics',
      statusCode: 429,
      metricCount: 1,
    });
    expect(res.body[1]).toMatchObject({ serviceId: 's1', endpoint: '/v1/traces' });
  });

  it('limit query param caps results', async () => {
    const { app, db } = makeHarness();
    const repo = createPushLogRepo(db);
    for (let i = 0; i < 5; i++) {
      repo.append({
        service_id: 's',
        endpoint: '/v1/traces',
        status_code: 200,
        response_body: '',
        span_count: 1,
        metric_count: null,
      });
    }
    const res = await request(app).get('/api/activity?limit=3');
    expect(res.body).toHaveLength(3);
  });

  it('GET /api/activity/by-service/:id filters', async () => {
    const { app, db } = makeHarness();
    const repo = createPushLogRepo(db);
    repo.append({
      service_id: 'a',
      endpoint: '/v1/traces',
      status_code: 200,
      response_body: '',
      span_count: 1,
      metric_count: null,
    });
    repo.append({
      service_id: 'b',
      endpoint: '/v1/traces',
      status_code: 200,
      response_body: '',
      span_count: 1,
      metric_count: null,
    });
    const res = await request(app).get('/api/activity/by-service/a');
    expect(res.body).toHaveLength(1);
    expect(res.body[0].serviceId).toBe('a');
  });
});
