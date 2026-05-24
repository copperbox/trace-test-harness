import { describe, it, expect } from 'vitest';
import {
  attr,
  attrs,
  dbAttrs,
  dependencyLabels,
  httpClientAttrs,
  messagingAttrs,
  rpcAttrs,
  serverAddressAttrs,
} from '../attrs';
import {
  SpanKind,
  SpanStatusCode,
  buildExportTraceRequest,
  buildSpan,
  byteSize,
  genSpanId,
  genTraceId,
} from '../traces';
import {
  buildExportMetricsRequest,
  buildGauge,
  buildHistogram,
  buildSum,
  dependencyHealthMetrics,
} from '../metrics';

describe('attrs', () => {
  it('produces stringValue for strings', () => {
    expect(attr('k', 'v')).toEqual({ key: 'k', value: { stringValue: 'v' } });
  });

  it('produces intValue (as string) for integers', () => {
    expect(attr('k', 42)).toEqual({ key: 'k', value: { intValue: '42' } });
  });

  it('produces doubleValue for floats', () => {
    expect(attr('k', 1.5)).toEqual({ key: 'k', value: { doubleValue: 1.5 } });
  });

  it('produces boolValue for booleans', () => {
    expect(attr('k', true)).toEqual({ key: 'k', value: { boolValue: true } });
  });

  it('produces arrayValue for arrays', () => {
    expect(attr('k', ['a', 'b'])).toEqual({
      key: 'k',
      value: {
        arrayValue: {
          values: [{ stringValue: 'a' }, { stringValue: 'b' }],
        },
      },
    });
  });

  it('produces kvlistValue for nested objects and round-trips DPS-107 shape', () => {
    const kv = attr('k', { inner: 'x', n: 7 });
    expect(kv).toEqual({
      key: 'k',
      value: {
        kvlistValue: {
          values: [
            { key: 'inner', value: { stringValue: 'x' } },
            { key: 'n', value: { intValue: '7' } },
          ],
        },
      },
    });
    expect(JSON.parse(JSON.stringify(kv))).toEqual(kv);
  });

  it('skips undefined record entries', () => {
    expect(attrs({ a: 'x', b: undefined })).toEqual([
      { key: 'a', value: { stringValue: 'x' } },
    ]);
  });

  it('dependencyLabels emits dependency.* keys', () => {
    const labels = dependencyLabels({
      name: 'postgres',
      type: 'database',
      impact: 'critical',
      description: 'main db',
      errorMessage: 'timeout',
    });
    const keys = labels.map((l) => l.key);
    expect(keys).toEqual([
      'dependency.name',
      'dependency.type',
      'dependency.impact',
      'dependency.description',
      'dependency.error_message',
    ]);
  });

  it('group helpers emit OTel semantic keys', () => {
    expect(httpClientAttrs({ method: 'GET', urlFull: 'https://x.test/a', status: 200 }).map((a) => a.key))
      .toEqual(['http.request.method', 'url.full', 'http.response.status_code']);
    expect(dbAttrs({ system: 'postgresql' }).map((a) => a.key)).toEqual(['db.system']);
    expect(messagingAttrs({ system: 'kafka', destination: 't1' }).map((a) => a.key))
      .toEqual(['messaging.system', 'messaging.destination.name']);
    expect(rpcAttrs({ system: 'grpc', service: 'svc', method: 'do' }).map((a) => a.key))
      .toEqual(['rpc.system', 'rpc.service', 'rpc.method']);
    expect(serverAddressAttrs({ address: 'api.x', port: 8080 }).map((a) => a.key))
      .toEqual(['server.address', 'server.port']);
  });
});

describe('id generators', () => {
  it('genTraceId returns 32 lowercase hex chars', () => {
    for (let i = 0; i < 16; i++) {
      const id = genTraceId();
      expect(id).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  it('genSpanId returns 16 lowercase hex chars', () => {
    for (let i = 0; i < 16; i++) {
      const id = genSpanId();
      expect(id).toMatch(/^[0-9a-f]{16}$/);
    }
  });
});

describe('buildSpan', () => {
  it('emits nanos as strings and computes end from start+duration', () => {
    const span = buildSpan({
      name: 'GET /x',
      kind: SpanKind.CLIENT,
      startNs: 1_700_000_000_000_000_000n,
      durationNs: 50_000_000n,
      traceId: 'a'.repeat(32),
      spanId: 'b'.repeat(16),
      attrs: httpClientAttrs({ method: 'GET', urlFull: 'https://x/a' }),
    });
    expect(span.startTimeUnixNano).toBe('1700000000000000000');
    expect(span.endTimeUnixNano).toBe('1700000000050000000');
    expect(typeof span.startTimeUnixNano).toBe('string');
    expect(typeof span.endTimeUnixNano).toBe('string');
    expect(span.kind).toBe(3);
  });

  it('omits status when UNSET, sets it for ERROR with message', () => {
    const ok = buildSpan({
      name: 's',
      kind: SpanKind.CLIENT,
      startNs: 0n,
      durationNs: 1n,
      status: SpanStatusCode.UNSET,
    });
    expect(ok.status).toBeUndefined();

    const err = buildSpan({
      name: 's',
      kind: SpanKind.CLIENT,
      startNs: 0n,
      durationNs: 1n,
      status: SpanStatusCode.ERROR,
      statusMessage: 'boom',
    });
    expect(err.status).toEqual({ code: 2, message: 'boom' });
  });

  it('generates IDs when not provided', () => {
    const span = buildSpan({ name: 's', kind: SpanKind.INTERNAL, startNs: 0n, durationNs: 1n });
    expect(span.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(span.spanId).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('buildExportTraceRequest — golden payload', () => {
  it('matches depsera ingest expected shape exactly', () => {
    const span = buildSpan({
      name: 'GET /api/users',
      kind: SpanKind.CLIENT,
      startNs: '1700000000000000000',
      durationNs: 50_000_000n,
      traceId: '0123456789abcdef0123456789abcdef',
      spanId: 'fedcba9876543210',
      attrs: [
        ...httpClientAttrs({ method: 'GET', urlFull: 'https://user-db/health', peerService: 'user-db' }),
      ],
    });

    const payload = buildExportTraceRequest({
      serviceName: 'my-service',
      spans: [span],
      scopeName: 'trace-test-harness',
    });

    const golden = {
      resourceSpans: [
        {
          resource: {
            attributes: [
              { key: 'service.name', value: { stringValue: 'my-service' } },
            ],
          },
          scopeSpans: [
            {
              scope: { name: 'trace-test-harness' },
              spans: [
                {
                  traceId: '0123456789abcdef0123456789abcdef',
                  spanId: 'fedcba9876543210',
                  name: 'GET /api/users',
                  kind: 3,
                  startTimeUnixNano: '1700000000000000000',
                  endTimeUnixNano: '1700000000050000000',
                  attributes: [
                    { key: 'http.request.method', value: { stringValue: 'GET' } },
                    { key: 'url.full', value: { stringValue: 'https://user-db/health' } },
                    { key: 'peer.service', value: { stringValue: 'user-db' } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    expect(payload).toEqual(golden);

    const roundtripped = JSON.parse(JSON.stringify(payload));
    expect(roundtripped).toEqual(golden);
  });

  it('produces a payload that mirrors depsera test fixture buildTracePayload', () => {
    const span = buildSpan({
      name: 'GET /api/users',
      kind: SpanKind.CLIENT,
      startNs: '1700000000000000000',
      durationNs: 50_000_000_000n,
      traceId: 'trace001trace001trace001trace001',
      spanId: 'span000000000000',
      attrs: [attr('peer.service', 'user-db')],
    });

    const payload = buildExportTraceRequest({
      serviceName: 'my-service',
      spans: [span],
      scopeName: 'test',
    });

    const rs = payload.resourceSpans[0];
    expect(rs.resource.attributes[0]).toEqual({
      key: 'service.name',
      value: { stringValue: 'my-service' },
    });
    const s = rs.scopeSpans[0].spans[0];
    expect(s.traceId).toMatch(/^[0-9a-z]{32}$/);
    expect(s.spanId).toMatch(/^[0-9a-z]{16}$/);
    expect(s.kind).toBe(3);
    expect(s.startTimeUnixNano).toBe('1700000000000000000');
    expect(s.endTimeUnixNano).toBe('1700000050000000000');
    expect(s.attributes).toContainEqual({
      key: 'peer.service',
      value: { stringValue: 'user-db' },
    });
  });

  it('merges custom resourceAttrs alongside service.name', () => {
    const payload = buildExportTraceRequest({
      serviceName: 'svc',
      resourceAttrs: [attr('deployment.environment', 'dev')],
      spans: [
        buildSpan({ name: 's', kind: SpanKind.SERVER, startNs: 0n, durationNs: 1n }),
      ],
    });
    const keys = payload.resourceSpans[0].resource.attributes.map((a) => a.key);
    expect(keys).toContain('service.name');
    expect(keys).toContain('deployment.environment');
  });
});

describe('metrics builders', () => {
  it('buildGauge emits a metric with gauge dataPoints and string timeUnixNano', () => {
    const m = buildGauge({
      name: 'g',
      unit: 'ms',
      dataPoints: [
        { labels: [attr('k', 'v')], value: 42, timeUnixNano: '1700000000000000000' },
      ],
    });
    expect(m.gauge).toBeDefined();
    expect(m.gauge!.dataPoints[0].asInt).toBe('42');
    expect(m.gauge!.dataPoints[0].timeUnixNano).toBe('1700000000000000000');
    expect(m.unit).toBe('ms');
  });

  it('buildSum sets isMonotonic and CUMULATIVE temporality by default', () => {
    const m = buildSum({
      name: 'c',
      dataPoints: [{ labels: [], value: 1, timeUnixNano: '1' }],
    });
    expect(m.sum!.aggregationTemporality).toBe(2);
    expect(m.sum!.isMonotonic).toBe(false);
  });

  it('buildHistogram emits string bucketCounts and explicitBounds', () => {
    const m = buildHistogram({
      name: 'h',
      unit: 'ms',
      dataPoints: [
        {
          labels: [attr('k', 'v')],
          count: 3,
          sum: 30,
          bounds: [10, 50, 100],
          bucketCounts: [1, 1, 1, 0],
          min: 5,
          max: 75,
          timeUnixNano: '1700000000000000000',
        },
      ],
    });
    const dp = m.histogram!.dataPoints[0];
    expect(dp.count).toBe('3');
    expect(dp.bucketCounts).toEqual(['1', '1', '1', '0']);
    expect(dp.explicitBounds).toEqual([10, 50, 100]);
    expect(dp.min).toBe(5);
    expect(dp.max).toBe(75);
  });

  it('dependencyHealthMetrics emits exactly the 5 expected metrics with dependency.* labels', () => {
    const metrics = dependencyHealthMetrics({
      deps: [
        {
          name: 'postgres',
          type: 'database',
          impact: 'critical',
          state: 0,
          healthy: true,
          latencyMs: 12,
          statusCode: 200,
        },
      ],
      timeUnixNano: '1700000000000000000',
    });
    expect(metrics.map((m) => m.name)).toEqual([
      'dependency.health.status',
      'dependency.health.healthy',
      'dependency.health.latency',
      'dependency.health.code',
      'dependency.health.check_skipped',
    ]);

    for (const m of metrics) {
      const labels = m.gauge!.dataPoints[0].attributes!.map((a) => a.key);
      expect(labels).toContain('dependency.name');
      expect(labels).toContain('dependency.type');
    }
  });

  it('buildExportMetricsRequest wraps metrics with service.name resource attr', () => {
    const req = buildExportMetricsRequest({
      serviceName: 'svc',
      metrics: dependencyHealthMetrics({
        deps: [{ name: 'db', type: 'database', state: 0, healthy: true, latencyMs: 1 }],
        timeUnixNano: '1700000000000000000',
      }),
    });
    expect(req.resourceMetrics[0].resource.attributes[0]).toEqual({
      key: 'service.name',
      value: { stringValue: 'svc' },
    });
    expect(req.resourceMetrics[0].scopeMetrics[0].metrics).toHaveLength(5);
  });
});

describe('byteSize', () => {
  it('returns the JSON-stringified byte length', () => {
    const payload = buildExportTraceRequest({
      serviceName: 'svc',
      spans: [buildSpan({ name: 's', kind: SpanKind.SERVER, startNs: 0n, durationNs: 1n })],
    });
    const size = byteSize(payload);
    expect(size).toBe(Buffer.byteLength(JSON.stringify(payload), 'utf8'));
    expect(size).toBeGreaterThan(0);
  });
});
