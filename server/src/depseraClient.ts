import { getDb } from './db';
import { createTeamsRepo } from './db/teamsRepo';
import { createPushLogRepo } from './db/pushLogRepo';
import { createSettingsRepo } from './db/settingsRepo';
import { byteSize } from './otlp';
import type {
  ExportTraceServiceRequest,
  ExportMetricsServiceRequest,
} from './otlp/types';

const TIMEOUT_MS = 10_000;
const TRACES_CAP_BYTES = 2 * 1024 * 1024;
const METRICS_CAP_BYTES = 1 * 1024 * 1024;
const USER_AGENT = 'trace-test-harness/0.1';

export interface PushResultPartialSuccess {
  rejectedDataPoints: number;
  errorMessage: string;
}

export interface PushResult {
  ok: boolean;
  statusCode: number;
  responseBody: string;
  partialSuccess?: PushResultPartialSuccess;
  error?: string;
  durationMs: number;
  payloadBytes: number;
}

interface PushOpts {
  serviceId?: string;
}

type Endpoint = '/v1/traces' | '/v1/metrics';

function baseUrl(): string {
  return createSettingsRepo(getDb()).get().depseraBaseUrl;
}

function countSpans(payload: ExportTraceServiceRequest): number {
  let n = 0;
  for (const rs of payload.resourceSpans ?? []) {
    for (const ss of rs.scopeSpans ?? []) {
      n += ss.spans?.length ?? 0;
    }
  }
  return n;
}

function countMetrics(payload: ExportMetricsServiceRequest): number {
  let n = 0;
  for (const rm of payload.resourceMetrics ?? []) {
    for (const sm of rm.scopeMetrics ?? []) {
      n += sm.metrics?.length ?? 0;
    }
  }
  return n;
}

function tryParsePartialSuccess(
  contentType: string | null,
  body: string,
): PushResultPartialSuccess | undefined {
  if (!body) return undefined;
  if (contentType && !contentType.toLowerCase().includes('json')) return undefined;
  try {
    const parsed = JSON.parse(body) as {
      partialSuccess?: { rejectedDataPoints?: number; errorMessage?: string };
    };
    const ps = parsed.partialSuccess;
    if (!ps) return undefined;
    return {
      rejectedDataPoints: Number(ps.rejectedDataPoints ?? 0),
      errorMessage: String(ps.errorMessage ?? ''),
    };
  } catch {
    return undefined;
  }
}

function logAttempt(
  endpoint: Endpoint,
  serviceId: string | undefined,
  statusCode: number,
  responseBody: string,
  spanCount: number | null,
  metricCount: number | null,
): void {
  const pushLog = createPushLogRepo(getDb());
  pushLog.append({
    service_id: serviceId ?? null,
    endpoint,
    status_code: statusCode,
    response_body: responseBody.length > 0 ? responseBody : null,
    span_count: spanCount,
    metric_count: metricCount,
  });
}

async function pushOtlp(
  endpoint: Endpoint,
  teamId: string,
  payload: ExportTraceServiceRequest | ExportMetricsServiceRequest,
  spanCount: number | null,
  metricCount: number | null,
  capBytes: number,
  opts?: PushOpts,
): Promise<PushResult> {
  const db = getDb();
  const teams = createTeamsRepo(db);
  const team = teams.get(teamId);
  if (!team) {
    throw new Error(`team not found: ${teamId}`);
  }

  const payloadBytes = byteSize(payload);
  const serviceId = opts?.serviceId;

  if (!team.depsera_api_key) {
    const error = `no api key for team ${team.name}`;
    logAttempt(endpoint, serviceId, 0, '', spanCount, metricCount);
    return { ok: false, statusCode: 0, responseBody: '', error, durationMs: 0, payloadBytes };
  }

  if (payloadBytes > capBytes) {
    const error = `payload too large: ${payloadBytes} bytes (cap ${capBytes})`;
    logAttempt(endpoint, serviceId, 0, '', spanCount, metricCount);
    return { ok: false, statusCode: 0, responseBody: '', error, durationMs: 0, payloadBytes };
  }

  const url = `${baseUrl()}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const start = Date.now();

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${team.depsera_api_key}`,
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const responseBody = await res.text();
    const durationMs = Date.now() - start;
    const partialSuccess = tryParsePartialSuccess(res.headers.get('content-type'), responseBody);
    const ok = res.status >= 200 && res.status < 300;

    logAttempt(endpoint, serviceId, res.status, responseBody, spanCount, metricCount);

    const result: PushResult = {
      ok,
      statusCode: res.status,
      responseBody,
      durationMs,
      payloadBytes,
    };
    if (partialSuccess) result.partialSuccess = partialSuccess;
    return result;
  } catch (err) {
    const durationMs = Date.now() - start;
    const aborted =
      (err as { name?: string }).name === 'AbortError' || controller.signal.aborted;
    const error = aborted
      ? `timeout after ${TIMEOUT_MS}ms`
      : (err as Error).message || 'fetch failed';
    logAttempt(endpoint, serviceId, 0, '', spanCount, metricCount);
    return { ok: false, statusCode: 0, responseBody: '', error, durationMs, payloadBytes };
  } finally {
    clearTimeout(timer);
  }
}

export async function pushTraces(
  teamId: string,
  payload: ExportTraceServiceRequest,
  opts?: PushOpts,
): Promise<PushResult> {
  return pushOtlp('/v1/traces', teamId, payload, countSpans(payload), null, TRACES_CAP_BYTES, opts);
}

export async function pushMetrics(
  teamId: string,
  payload: ExportMetricsServiceRequest,
  opts?: PushOpts,
): Promise<PushResult> {
  return pushOtlp(
    '/v1/metrics',
    teamId,
    payload,
    null,
    countMetrics(payload),
    METRICS_CAP_BYTES,
    opts,
  );
}
