import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeHarness } from './helpers';

describe('settings routes', () => {
  it('GET returns the seeded default depsera base URL', async () => {
    const { app } = makeHarness();
    const res = await request(app).get('/api/settings');
    expect(res.status).toBe(200);
    expect(typeof res.body.depseraBaseUrl).toBe('string');
    expect(res.body.depseraBaseUrl).toMatch(/^https?:\/\//);
  });

  it('PUT updates and trims trailing slashes', async () => {
    const { app } = makeHarness();
    const res = await request(app)
      .put('/api/settings')
      .send({ depseraBaseUrl: 'https://depsera.dev.local:8443/' });
    expect(res.status).toBe(200);
    expect(res.body.depseraBaseUrl).toBe('https://depsera.dev.local:8443');

    const get = await request(app).get('/api/settings');
    expect(get.body.depseraBaseUrl).toBe('https://depsera.dev.local:8443');
  });

  it('PUT rejects invalid URLs', async () => {
    const { app } = makeHarness();
    const res = await request(app).put('/api/settings').send({ depseraBaseUrl: 'not a url' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('PUT rejects non-http schemes', async () => {
    const { app } = makeHarness();
    const res = await request(app)
      .put('/api/settings')
      .send({ depseraBaseUrl: 'ftp://example.com' });
    expect(res.status).toBe(400);
  });

  it('PUT requires depseraBaseUrl in body', async () => {
    const { app } = makeHarness();
    const res = await request(app).put('/api/settings').send({});
    expect(res.status).toBe(400);
  });
});
