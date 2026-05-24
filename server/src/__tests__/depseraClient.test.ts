import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '../db/migrations';
import { createTeamsRepo } from '../db/teamsRepo';
import { createPushLogRepo } from '../db/pushLogRepo';
import type { ExportTraceServiceRequest, ExportMetricsServiceRequest } from '../otlp/types';

let memDb: Database.Database;

vi.mock('../db', async () => {
  const real = await vi.importActual<typeof import('../db')>('../db');
  return {
    ...real,
    getDb: () => memDb,
  };
});

import { pushTraces, pushMetrics } from '../depseraClient';

function freshDb(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  return db;
}

function makeTracePayload(spanCount = 1): ExportTraceServiceRequest {
  return {
    resourceSpans: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: 'svc' } }] },
        scopeSpans: [
          {
            spans: Array.from({ length: spanCount }, (_, i) => ({
              traceId: 'a'.repeat(32),
              spanId: 'b'.repeat(16),
              name: `op-${i}`,
              kind: 3 as const,
              startTimeUnixNano: '1',
              endTimeUnixNano: '2',
              attributes: [],
            })),
          },
        ],
      },
    ],
  };
}

function makeMetricsPayload(metricCount = 1): ExportMetricsServiceRequest {
  return {
    resourceMetrics: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: 'svc' } }] },
        scopeMetrics: [
          {
            metrics: Array.from({ length: metricCount }, (_, i) => ({
              name: `m-${i}`,
              gauge: { dataPoints: [] },
            })),
          },
        ],
      },
    ],
  };
}

function mockFetch(impl: (url: string, init: RequestInit) => Promise<Response> | Response) {
  vi.stubGlobal('fetch', vi.fn(impl as unknown as typeof fetch));
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('depseraClient', () => {
  let teamIdWithKey: string;
  let teamIdNoKey: string;

  beforeEach(() => {
    memDb = freshDb();
    const teams = createTeamsRepo(memDb);
    const t1 = teams.create({ name: 'alpha', depsera_api_key: 'dps_secret_key_1234567890' });
    teamIdWithKey = t1.id;
    const t2 = teams.create({ name: 'beta' });
    teamIdNoKey = t2.id;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    memDb.close();
  });

  it('happy path: 200 OK parses partialSuccess and appends push_log', async () => {
    mockFetch(() => jsonResponse(200, { partialSuccess: { rejectedDataPoints: 0, errorMessage: '' } }));

    const result = await pushTraces(teamIdWithKey, makeTracePayload(3), { serviceId: 'svc-1' });

    expect(result.ok).toBe(true);
    expect(result.statusCode).toBe(200);
    expect(result.partialSuccess).toEqual({ rejectedDataPoints: 0, errorMessage: '' });
    expect(result.payloadBytes).toBeGreaterThan(0);

    const logs = createPushLogRepo(memDb).tail(5);
    expect(logs.length).toBe(1);
    expect(logs[0].endpoint).toBe('/v1/traces');
    expect(logs[0].status_code).toBe(200);
    expect(logs[0].span_count).toBe(3);
    expect(logs[0].service_id).toBe('svc-1');
  });

  it('429 rate limit returns ok:false, preserves body, logs row', async () => {
    mockFetch(() =>
      new Response('rate limited', { status: 429, headers: { 'content-type': 'text/plain' } }),
    );

    const result = await pushTraces(teamIdWithKey, makeTracePayload(1));
    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(429);
    expect(result.responseBody).toBe('rate limited');
    expect(result.partialSuccess).toBeUndefined();

    const logs = createPushLogRepo(memDb).tail(5);
    expect(logs[0].status_code).toBe(429);
    expect(logs[0].response_body).toBe('rate limited');
  });

  it('400 with partial rejection: ok:false but partialSuccess populated', async () => {
    mockFetch(() =>
      jsonResponse(400, { partialSuccess: { rejectedDataPoints: 2, errorMessage: 'bad' } }),
    );

    const result = await pushMetrics(teamIdWithKey, makeMetricsPayload(5));
    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(400);
    expect(result.partialSuccess).toEqual({ rejectedDataPoints: 2, errorMessage: 'bad' });

    const logs = createPushLogRepo(memDb).tail(5);
    expect(logs[0].endpoint).toBe('/v1/metrics');
    expect(logs[0].status_code).toBe(400);
    expect(logs[0].metric_count).toBe(5);
  });

  it('network error: fetch throws → ok:false, error populated, push_log has status 0', async () => {
    mockFetch(() => {
      throw new Error('ECONNREFUSED');
    });

    const result = await pushTraces(teamIdWithKey, makeTracePayload());
    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(0);
    expect(result.error).toMatch(/ECONNREFUSED/);

    const logs = createPushLogRepo(memDb).tail(5);
    expect(logs[0].status_code).toBe(0);
  });

  it('timeout via AbortError → error mentions timeout', async () => {
    mockFetch(() => {
      const err = new Error('aborted');
      (err as Error & { name: string }).name = 'AbortError';
      throw err;
    });

    const result = await pushTraces(teamIdWithKey, makeTracePayload());
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/timeout/);

    const logs = createPushLogRepo(memDb).tail(5);
    expect(logs[0].status_code).toBe(0);
  });

  it('team missing → throws', async () => {
    mockFetch(() => jsonResponse(200, {}));
    await expect(pushTraces('does-not-exist', makeTracePayload())).rejects.toThrow(
      /team not found: does-not-exist/,
    );
  });

  it('team without key: no fetch called, push_log row appended with status 0', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const result = await pushTraces(teamIdNoKey, makeTracePayload());
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(0);
    expect(result.error).toMatch(/no api key for team beta/);

    const logs = createPushLogRepo(memDb).tail(5);
    expect(logs.length).toBe(1);
    expect(logs[0].status_code).toBe(0);
  });

  it('payload too large for traces: no fetch, error mentions size, push_log appended', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    // Build a payload that exceeds 2 MB by stuffing a giant attribute.
    const huge = makeTracePayload(1);
    const bigString = 'x'.repeat(2 * 1024 * 1024 + 100);
    huge.resourceSpans[0].scopeSpans[0].spans[0].attributes = [
      { key: 'blob', value: { stringValue: bigString } },
    ];

    const result = await pushTraces(teamIdWithKey, huge, { serviceId: 'svc-big' });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/payload too large/);
    expect(result.payloadBytes).toBeGreaterThan(2 * 1024 * 1024);

    const logs = createPushLogRepo(memDb).tail(5);
    expect(logs.length).toBe(1);
    expect(logs[0].service_id).toBe('svc-big');
    expect(logs[0].status_code).toBe(0);
  });

  it('payload too large for metrics: 1 MB cap enforced', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const huge = makeMetricsPayload(1);
    const bigString = 'y'.repeat(1 * 1024 * 1024 + 100);
    huge.resourceMetrics[0].scopeMetrics[0].metrics[0].description = bigString;

    const result = await pushMetrics(teamIdWithKey, huge);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.error).toMatch(/payload too large/);

    const logs = createPushLogRepo(memDb).tail(5);
    expect(logs[0].endpoint).toBe('/v1/metrics');
  });

  it('sends correct URL, headers, and counts spans/metrics in log', async () => {
    const captured: { url?: string; init?: RequestInit } = {};
    mockFetch((url, init) => {
      captured.url = url;
      captured.init = init;
      return jsonResponse(200, { partialSuccess: { rejectedDataPoints: 0, errorMessage: '' } });
    });

    await pushTraces(teamIdWithKey, makeTracePayload(7));
    expect(captured.url).toMatch(/\/v1\/traces$/);
    const headers = captured.init?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.Authorization).toBe('Bearer dps_secret_key_1234567890');
    expect(headers['User-Agent']).toBe('trace-test-harness/0.1');

    await pushMetrics(teamIdWithKey, makeMetricsPayload(4));
    expect(captured.url).toMatch(/\/v1\/metrics$/);

    const logs = createPushLogRepo(memDb).tail(5);
    expect(logs.length).toBe(2);
    const traceLog = logs.find((l) => l.endpoint === '/v1/traces')!;
    const metricLog = logs.find((l) => l.endpoint === '/v1/metrics')!;
    expect(traceLog.span_count).toBe(7);
    expect(metricLog.metric_count).toBe(4);
  });

  it('honors depsera base URL from settings', async () => {
    const { createSettingsRepo } = await import('../db/settingsRepo');
    createSettingsRepo(memDb).setDepseraBaseUrl('http://example.test:9999');
    const captured: { url?: string } = {};
    mockFetch((url) => {
      captured.url = url;
      return jsonResponse(200, {});
    });

    await pushTraces(teamIdWithKey, makeTracePayload());
    expect(captured.url).toBe('http://example.test:9999/v1/traces');
  });
});
