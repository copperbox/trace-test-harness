import type { Dependency, Service, Team, ToggleState } from '../db/types';
import type {
  ExportMetricsServiceRequest,
  ExportTraceServiceRequest,
} from '../otlp/types';
import { byteSize } from '../otlp';
import { pushMetrics, pushTraces } from '../depseraClient';
import { buildTickSpans } from './spanBuilder';
import { buildTickMetrics } from './metricsBuilder';

type Rng = () => number;
type PushTracesFn = typeof pushTraces;
type PushMetricsFn = typeof pushMetrics;

export interface TickPushResult {
  ok: boolean;
  statusCode: number;
  spanCount: number;
  bytes: number;
  durationMs: number;
  error?: string;
}

export interface TickMetricsResult {
  ok: boolean;
  statusCode: number;
  metricCount: number;
  bytes: number;
  durationMs: number;
  error?: string;
}

export interface TickResult {
  serviceId: string;
  tickIndex: number;
  tracesPushed: TickPushResult;
  metricsPushed?: TickMetricsResult;
  skippedReason?: 'circuit_breaker_open' | 'no_api_key';
}

export interface ServiceEmitterDeps {
  pushTracesFn?: PushTracesFn;
  pushMetricsFn?: PushMetricsFn;
  rng?: Rng;
  now?: () => number;
}

export interface ServiceEmitterOpts {
  service: Service;
  team: Team;
  deps: Dependency[];
  inject?: ServiceEmitterDeps;
}

const CIRCUIT_BREAKER_MS = 5 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 30 * 1000;
const RATE_LIMIT_DIVISOR = 10;

function countMetrics(payload: ExportMetricsServiceRequest): number {
  let n = 0;
  for (const rm of payload.resourceMetrics) {
    for (const sm of rm.scopeMetrics) n += sm.metrics.length;
  }
  return n;
}

function countSpans(payload: ExportTraceServiceRequest): number {
  let n = 0;
  for (const rs of payload.resourceSpans) {
    for (const ss of rs.scopeSpans) n += ss.spans.length;
  }
  return n;
}

export class ServiceEmitter {
  private service: Service;
  private team: Team;
  private deps: Dependency[];
  private tickIndex = 0;
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<unknown> | null = null;
  private lastResult?: TickResult;
  private circuitBreakerSetAt: number | null = null;
  private rateLimitSetAt: number | null = null;
  private readonly pushTracesFn: PushTracesFn;
  private readonly pushMetricsFn: PushMetricsFn;
  private readonly rng: Rng;
  private readonly now: () => number;

  constructor(opts: ServiceEmitterOpts) {
    this.service = opts.service;
    this.team = opts.team;
    this.deps = opts.deps;
    this.pushTracesFn = opts.inject?.pushTracesFn ?? pushTraces;
    this.pushMetricsFn = opts.inject?.pushMetricsFn ?? pushMetrics;
    this.rng = opts.inject?.rng ?? Math.random;
    this.now = opts.inject?.now ?? Date.now;
  }

  start(): void {
    if (this.timer) return;
    this.scheduleTimer();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.inFlight) {
      try {
        await this.inFlight;
      } catch {
        // swallow — push errors are recorded in lastResult
      }
    }
  }

  updateConfig(patch: { service?: Service; deps?: Dependency[]; team?: Team }): void {
    const prevInterval = this.effectiveIntervalMs();
    if (patch.service) this.service = patch.service;
    if (patch.deps) this.deps = patch.deps;
    if (patch.team) this.team = patch.team;

    const wasCircuit = this.service.toggles.circuit_breaker_force_open;
    if (!wasCircuit && this.circuitBreakerSetAt !== null) {
      this.circuitBreakerSetAt = null;
    }

    const newInterval = this.effectiveIntervalMs();
    if (this.timer && newInterval !== prevInterval) {
      clearInterval(this.timer);
      this.timer = null;
      this.scheduleTimer();
    }
  }

  async tickOnce(): Promise<TickResult> {
    this.tickIndex++;
    return this.runEmit(this.service.toggles, this.service.toggles.spans_per_emit, this.tickIndex);
  }

  async fireBurst(opts: {
    spanCount: number;
    overrideToggles?: Partial<ToggleState>;
  }): Promise<TickResult> {
    const toggles: ToggleState = { ...this.service.toggles, ...(opts.overrideToggles ?? {}) };
    return this.runEmit(toggles, opts.spanCount, this.tickIndex);
  }

  isRunning(): boolean {
    return this.timer !== null;
  }

  getState(): { tickIndex: number; lastResult?: TickResult; isRunning: boolean } {
    return {
      tickIndex: this.tickIndex,
      lastResult: this.lastResult,
      isRunning: this.isRunning(),
    };
  }

  getService(): Service {
    return this.service;
  }

  private effectiveIntervalMs(): number {
    const base = this.service.emit_interval_ms;
    if (
      this.service.toggles.force_rate_limit &&
      this.rateLimitSetAt !== null &&
      this.now() - this.rateLimitSetAt < RATE_LIMIT_WINDOW_MS
    ) {
      return Math.max(1, Math.floor(base / RATE_LIMIT_DIVISOR));
    }
    return base;
  }

  private scheduleTimer(): void {
    if (this.service.toggles.force_rate_limit && this.rateLimitSetAt === null) {
      this.rateLimitSetAt = this.now();
    }
    const interval = this.effectiveIntervalMs();
    this.timer = setInterval(() => {
      void this.tickOnce();
    }, interval);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  private circuitBreakerOpen(): boolean {
    if (!this.service.toggles.circuit_breaker_force_open) return false;
    if (this.circuitBreakerSetAt === null) {
      this.circuitBreakerSetAt = this.now();
    }
    if (this.now() - this.circuitBreakerSetAt >= CIRCUIT_BREAKER_MS) {
      this.circuitBreakerSetAt = null;
      return false;
    }
    return true;
  }

  private async runEmit(
    toggles: ToggleState,
    spanCount: number,
    tickIndex: number,
  ): Promise<TickResult> {
    if (this.circuitBreakerOpen()) {
      const result: TickResult = {
        serviceId: this.service.id,
        tickIndex,
        tracesPushed: {
          ok: false,
          statusCode: 0,
          spanCount: 0,
          bytes: 0,
          durationMs: 0,
          error: 'circuit_breaker_open',
        },
        skippedReason: 'circuit_breaker_open',
      };
      this.lastResult = result;
      return result;
    }

    const svcForBuild: Service = { ...this.service, toggles };
    const built = buildTickSpans({
      service: svcForBuild,
      deps: this.deps,
      toggles,
      spanCount,
      tickIndex,
      rng: this.rng,
    });

    const tracesBytes = byteSize(built.request);
    const traceStart = this.now();
    const tracesPromise = this.pushTracesFn(this.team.id, built.request, {
      serviceId: this.service.id,
    });
    this.inFlight = tracesPromise;
    const tracesPush = await tracesPromise;
    const tracesPushed: TickPushResult = {
      ok: tracesPush.ok,
      statusCode: tracesPush.statusCode,
      spanCount: countSpans(built.request),
      bytes: tracesBytes,
      durationMs: tracesPush.durationMs ?? this.now() - traceStart,
    };
    if (tracesPush.error) tracesPushed.error = tracesPush.error;

    let metricsPushed: TickMetricsResult | undefined;
    const metricsRequest = buildTickMetrics({
      service: svcForBuild,
      deps: this.deps,
      toggles,
      latenciesMs: built.latenciesMs,
      effectiveServiceName: built.effectiveServiceName,
    });
    const metricsBytes = byteSize(metricsRequest);
    const metricsStart = this.now();
    const metricsPromise = this.pushMetricsFn(this.team.id, metricsRequest, {
      serviceId: this.service.id,
    });
    this.inFlight = metricsPromise;
    const metricsPush = await metricsPromise;
    metricsPushed = {
      ok: metricsPush.ok,
      statusCode: metricsPush.statusCode,
      metricCount: countMetrics(metricsRequest),
      bytes: metricsBytes,
      durationMs: metricsPush.durationMs ?? this.now() - metricsStart,
    };
    if (metricsPush.error) metricsPushed.error = metricsPush.error;

    this.inFlight = null;

    const result: TickResult = {
      serviceId: this.service.id,
      tickIndex,
      tracesPushed,
      metricsPushed,
    };
    this.lastResult = result;
    return result;
  }
}
