import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ServiceEmitter } from '../ServiceEmitter';
import type {
  Dependency,
  Service,
  Team,
  ToggleState,
} from '../../db/types';
import type {
  ExportMetricsServiceRequest,
  ExportTraceServiceRequest,
  Span,
} from '../../otlp/types';
import type { PushResult } from '../../depseraClient';

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const baseToggles: ToggleState = {
  health_state: 'ok',
  circuit_breaker_force_open: false,
  skipped_deps: [],
  latency_profile: 'baseline',
  latency_unit: 'ms',
  histogram_enabled: false,
  error_rate_pct: 0,
  error_5xx_pct: 0,
  error_4xx_pct: 0,
  span_kinds: { SERVER: 1, CLIENT: 1, PRODUCER: 0, CONSUMER: 0, INTERNAL: 0 },
  attribute_groups: ['http'],
  structured_attrs: false,
  unknown_service_name: false,
  new_external_dep: false,
  dep_name_for_match: null,
  custom_metric_names: {},
  partial_push: false,
  spans_per_emit: 10,
  force_rate_limit: false,
};

const team: Team = {
  id: 'team-1',
  name: 'team',
  depsera_api_key: 'dps_key',
  notes: null,
};

function mkService(overrides: Partial<Service> = {}): Service {
  const { toggles: overrideToggles, ...rest } = overrides;
  return {
    id: 'svc-1',
    team_id: team.id,
    name: 'frontend',
    http_port: 4100,
    health_format: 'default',
    schema_config: null,
    is_running: false,
    emit_interval_ms: 1000,
    ...rest,
    toggles: { ...baseToggles, ...(overrideToggles ?? {}) },
  };
}

const deps: Dependency[] = [
  {
    id: 'd1',
    from_service_id: 'svc-1',
    to_service_id: null,
    external_name: 'orders-service',
    dep_type: 'rest',
    attrs: null,
  },
  {
    id: 'd2',
    from_service_id: 'svc-1',
    to_service_id: null,
    external_name: 'pg-main',
    dep_type: 'database',
    attrs: null,
  },
];

const okPush: PushResult = {
  ok: true,
  statusCode: 200,
  responseBody: '{}',
  durationMs: 5,
  payloadBytes: 100,
};

function mkEmitter(opts: {
  service?: Service;
  pushTracesFn?: ReturnType<typeof vi.fn>;
  pushMetricsFn?: ReturnType<typeof vi.fn>;
  rng?: () => number;
  now?: () => number;
}) {
  const pushTracesFn = opts.pushTracesFn ?? vi.fn().mockResolvedValue(okPush);
  const pushMetricsFn = opts.pushMetricsFn ?? vi.fn().mockResolvedValue(okPush);
  const emitter = new ServiceEmitter({
    service: opts.service ?? mkService(),
    team,
    deps,
    inject: {
      pushTracesFn: pushTracesFn as unknown as typeof import('../../depseraClient').pushTraces,
      pushMetricsFn: pushMetricsFn as unknown as typeof import('../../depseraClient').pushMetrics,
      rng: opts.rng ?? seededRng(42),
      now: opts.now,
    },
  });
  return { emitter, pushTracesFn, pushMetricsFn };
}

function spansFromRequest(req: ExportTraceServiceRequest): Span[] {
  return req.resourceSpans.flatMap((rs) => rs.scopeSpans.flatMap((ss) => ss.spans));
}

function resourceServiceName(req: ExportTraceServiceRequest): string {
  const rs = req.resourceSpans[0];
  const attr = rs.resource.attributes.find((kv) => kv.key === 'service.name');
  return attr?.value.stringValue ?? '';
}

function metricNames(req: ExportMetricsServiceRequest): string[] {
  return req.resourceMetrics.flatMap((rm) => rm.scopeMetrics.flatMap((sm) => sm.metrics.map((m) => m.name)));
}

describe('ServiceEmitter.tickOnce', () => {
  it('builds spans_per_emit spans and pushes to the right team+service', async () => {
    const { emitter, pushTracesFn } = mkEmitter({});
    const result = await emitter.tickOnce();

    expect(result.tickIndex).toBe(1);
    expect(pushTracesFn).toHaveBeenCalledTimes(1);
    const [teamArg, payload, opts] = pushTracesFn.mock.calls[0];
    expect(teamArg).toBe('team-1');
    expect(opts).toEqual({ serviceId: 'svc-1' });
    const spans = spansFromRequest(payload as ExportTraceServiceRequest);
    expect(spans.length).toBe(10);
    expect(result.tracesPushed.spanCount).toBe(10);
  });

  it('latency from profile is reflected in span durations', async () => {
    const { emitter, pushTracesFn } = mkEmitter({});
    await emitter.tickOnce();
    const payload = pushTracesFn.mock.calls[0][1] as ExportTraceServiceRequest;
    const spans = spansFromRequest(payload);
    for (const s of spans) {
      const dur = BigInt(s.endTimeUnixNano) - BigInt(s.startTimeUnixNano);
      expect(dur).toBeGreaterThan(0n);
      // baseline ~50ms +/- noise, < 1s for sure
      expect(dur).toBeLessThan(1_000_000_000n);
    }
  });

  it('error_rate_pct=100 marks every span as error', async () => {
    const service = mkService({
      toggles: { ...baseToggles, error_rate_pct: 100, spans_per_emit: 20 },
    });
    const { emitter, pushTracesFn } = mkEmitter({ service });
    await emitter.tickOnce();
    const payload = pushTracesFn.mock.calls[0][1] as ExportTraceServiceRequest;
    const spans = spansFromRequest(payload);
    expect(spans.every((s) => s.status?.code === 2)).toBe(true);
  });

  it('circuit_breaker_force_open skips push and returns skippedReason', async () => {
    const service = mkService({
      toggles: { ...baseToggles, circuit_breaker_force_open: true },
    });
    const { emitter, pushTracesFn, pushMetricsFn } = mkEmitter({ service });
    const result = await emitter.tickOnce();
    expect(result.skippedReason).toBe('circuit_breaker_open');
    expect(pushTracesFn).not.toHaveBeenCalled();
    expect(pushMetricsFn).not.toHaveBeenCalled();
  });

  it('unknown_service_name overrides the resource service.name', async () => {
    const service = mkService({
      toggles: { ...baseToggles, unknown_service_name: true },
    });
    const { emitter, pushTracesFn } = mkEmitter({ service });
    await emitter.tickOnce();
    const payload = pushTracesFn.mock.calls[0][1] as ExportTraceServiceRequest;
    const name = resourceServiceName(payload);
    expect(name).not.toBe('frontend');
    expect(name.startsWith('frontend-unknown-')).toBe(true);
  });

  it('new_external_dep injects an unknown peer.service into at least one span', async () => {
    const service = mkService({
      toggles: {
        ...baseToggles,
        new_external_dep: true,
        span_kinds: { SERVER: 0, CLIENT: 1, PRODUCER: 0, CONSUMER: 0, INTERNAL: 0 },
        spans_per_emit: 10,
        attribute_groups: ['http'],
      },
    });
    const { emitter, pushTracesFn } = mkEmitter({ service });
    await emitter.tickOnce();
    const payload = pushTracesFn.mock.calls[0][1] as ExportTraceServiceRequest;
    const spans = spansFromRequest(payload);
    const peerNames = spans
      .map((s) => s.attributes.find((a) => a.key === 'peer.service')?.value.stringValue)
      .filter((v): v is string => Boolean(v));
    const known = new Set(['orders-service', 'pg-main']);
    const hasUnknown = peerNames.some((n) => !known.has(n));
    expect(hasUnknown).toBe(true);
  });

  it('histogram_enabled adds a histogram metric', async () => {
    const service = mkService({
      toggles: { ...baseToggles, histogram_enabled: true },
    });
    const { emitter, pushMetricsFn } = mkEmitter({ service });
    await emitter.tickOnce();
    const payload = pushMetricsFn.mock.calls[0][1] as ExportMetricsServiceRequest;
    const metrics = payload.resourceMetrics.flatMap((rm) =>
      rm.scopeMetrics.flatMap((sm) => sm.metrics),
    );
    const histo = metrics.find((m) => m.histogram !== undefined);
    expect(histo).toBeDefined();
    expect(histo?.name).toContain('histogram');
  });

  it('custom_metric_names rename emitted metric names', async () => {
    const service = mkService({
      toggles: {
        ...baseToggles,
        custom_metric_names: { 'dependency.health.status': 'custom.health.state' },
      },
    });
    const { emitter, pushMetricsFn } = mkEmitter({ service });
    await emitter.tickOnce();
    const payload = pushMetricsFn.mock.calls[0][1] as ExportMetricsServiceRequest;
    const names = metricNames(payload);
    expect(names).toContain('custom.health.state');
    expect(names).not.toContain('dependency.health.status');
  });

  it('fireBurst produces exactly spanCount spans in one push', async () => {
    const { emitter, pushTracesFn } = mkEmitter({});
    const result = await emitter.fireBurst({ spanCount: 50 });
    expect(pushTracesFn).toHaveBeenCalledTimes(1);
    expect(result.tracesPushed.spanCount).toBe(50);
    const payload = pushTracesFn.mock.calls[0][1] as ExportTraceServiceRequest;
    const spans = spansFromRequest(payload);
    expect(spans.length).toBe(50);
  });
});

describe('ServiceEmitter.start', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('advancing fake timers by emit_interval_ms triggers exactly one push', async () => {
    const { emitter, pushTracesFn } = mkEmitter({
      service: mkService({ emit_interval_ms: 500 }),
    });
    emitter.start();
    expect(pushTracesFn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(pushTracesFn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(pushTracesFn).toHaveBeenCalledTimes(2);
    await emitter.stop();
  });
});

describe('ServiceEmitter.updateConfig', () => {
  it('swaps active toggles atomically', async () => {
    const { emitter, pushTracesFn } = mkEmitter({});
    const next = mkService({
      toggles: { ...baseToggles, error_rate_pct: 100, spans_per_emit: 5 },
    });
    emitter.updateConfig({ service: next });
    await emitter.tickOnce();
    const payload = pushTracesFn.mock.calls[0][1] as ExportTraceServiceRequest;
    const spans = spansFromRequest(payload);
    expect(spans.length).toBe(5);
    expect(spans.every((s) => s.status?.code === 2)).toBe(true);
  });
});
