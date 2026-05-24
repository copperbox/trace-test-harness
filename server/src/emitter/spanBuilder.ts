import type {
  ExportTraceServiceRequest,
  KeyValue,
  Span,
  SpanKindValue,
} from '../otlp/types';
import {
  attr,
  attrs,
  buildExportTraceRequest,
  buildSpan,
  dbAttrs,
  httpClientAttrs,
  messagingAttrs,
  mergeAttrs,
  rpcAttrs,
  SpanKind,
  SpanStatusCode,
} from '../otlp';
import { rollErrorBatch } from './errors';
import { sampleLatencyBatch } from './profiles';
import type {
  AttributeGroup,
  Dependency,
  Service,
  SpanKind as SpanKindName,
  SpanKindWeights,
  ToggleState,
} from '../db/types';

type Rng = () => number;

const EXTERNAL_POOL = [
  'stripe',
  'twilio',
  'sendgrid',
  'auth0',
  'shopify-api',
  'segment',
  'cloudflare-edge',
  'launchdarkly',
];

const SPAN_KIND_VALUE: Record<SpanKindName, SpanKindValue> = {
  INTERNAL: SpanKind.INTERNAL,
  SERVER: SpanKind.SERVER,
  CLIENT: SpanKind.CLIENT,
  PRODUCER: SpanKind.PRODUCER,
  CONSUMER: SpanKind.CONSUMER,
};

function pickWeighted<T extends string>(rng: Rng, weights: Record<T, number>): T {
  const entries = Object.entries(weights) as [T, number][];
  let total = 0;
  for (const [, w] of entries) total += w > 0 ? w : 0;
  if (total <= 0) return entries[0][0];
  let r = rng() * total;
  for (const [k, w] of entries) {
    const ww = w > 0 ? w : 0;
    if (r < ww) return k;
    r -= ww;
  }
  return entries[entries.length - 1][0];
}

function pickFrom<T>(rng: Rng, arr: readonly T[]): T {
  return arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
}

function depName(dep: Dependency): string {
  return dep.external_name ?? dep.to_service_id ?? dep.id;
}

function attrsForGroup(
  group: AttributeGroup,
  target: string,
  rng: Rng,
): KeyValue[] {
  switch (group) {
    case 'http':
      return mergeAttrs(
        httpClientAttrs({
          method: pickFrom(rng, ['GET', 'POST', 'PUT', 'DELETE']),
          urlFull: `https://${target}/api/v1/resource`,
          peerService: target,
        }),
      );
    case 'db':
      return dbAttrs({
        system: pickFrom(rng, ['postgresql', 'mysql', 'redis']),
        statement: 'SELECT 1',
        operation: 'SELECT',
      });
    case 'messaging':
      return messagingAttrs({
        system: pickFrom(rng, ['kafka', 'rabbitmq', 'sqs']),
        destination: target,
        operation: 'publish',
      });
    case 'rpc':
      return rpcAttrs({
        system: 'grpc',
        service: target,
        method: 'Invoke',
      });
    case 'custom':
      return attrs({ 'app.target': target, 'app.kind': 'custom' });
  }
}

function structuredAttrs(): KeyValue[] {
  return [
    {
      key: 'app.tags',
      value: { arrayValue: { values: [{ stringValue: 'a' }, { stringValue: 'b' }] } },
    },
    {
      key: 'app.context',
      value: {
        kvlistValue: {
          values: [
            { key: 'tenant', value: { stringValue: 't-1' } },
            { key: 'shard', value: { intValue: '7' } },
          ],
        },
      },
    },
  ];
}

function depAttrsToKv(dep: Dependency): KeyValue[] {
  if (!dep.attrs) return [];
  return attrs(dep.attrs as Record<string, unknown>);
}

function unknownSuffix(rng: Rng): string {
  return `unknown-${Math.floor(rng() * 1_000_000).toString(36)}`;
}

function externalName(rng: Rng, exclude: Set<string>): string {
  for (let i = 0; i < EXTERNAL_POOL.length * 2; i++) {
    const candidate = pickFrom(rng, EXTERNAL_POOL);
    if (!exclude.has(candidate)) return candidate;
  }
  return `ext-${Math.floor(rng() * 1_000_000).toString(36)}`;
}

export interface BuildTickSpansInput {
  service: Service;
  deps: Dependency[];
  toggles: ToggleState;
  spanCount: number;
  tickIndex: number;
  rng?: Rng;
}

export interface BuildTickSpansResult {
  request: ExportTraceServiceRequest;
  spans: Span[];
  latenciesMs: number[];
  effectiveServiceName: string;
}

export function buildTickSpans(input: BuildTickSpansInput): BuildTickSpansResult {
  const rng = input.rng ?? Math.random;
  const { service, deps, toggles, spanCount, tickIndex } = input;

  const latencies = sampleLatencyBatch(
    { profile: toggles.latency_profile, tickIndex, rng },
    spanCount,
  );
  const errors = rollErrorBatch(
    {
      errorRatePct: toggles.error_rate_pct,
      error5xxPct: toggles.error_5xx_pct,
      error4xxPct: toggles.error_4xx_pct,
      rng,
    },
    spanCount,
  );

  const kinds = toggles.span_kinds;
  const totalKindWeight = Object.values(kinds).reduce((a, b) => a + (b > 0 ? b : 0), 0);
  const usableKinds: SpanKindWeights =
    totalKindWeight > 0
      ? kinds
      : { SERVER: 1, CLIENT: 1, PRODUCER: 0, CONSUMER: 0, INTERNAL: 0 };

  const attrGroups: AttributeGroup[] =
    toggles.attribute_groups.length > 0 ? toggles.attribute_groups : ['http'];

  const nowMs = Date.now();
  const knownDepNames = new Set(deps.map(depName));
  const swapIdx =
    toggles.new_external_dep && spanCount > 0 ? Math.floor(rng() * spanCount) : -1;

  const spans: Span[] = new Array(spanCount);
  for (let i = 0; i < spanCount; i++) {
    const kindName = pickWeighted(rng, usableKinds);
    const kind = SPAN_KIND_VALUE[kindName];

    let target: string;
    let baselineAttrs: KeyValue[] = [];
    const isOutbound = kind === SpanKind.CLIENT || kind === SpanKind.PRODUCER;

    if (isOutbound) {
      if (i === swapIdx) {
        target = externalName(rng, knownDepNames);
      } else if (toggles.dep_name_for_match) {
        target = toggles.dep_name_for_match;
      } else if (deps.length > 0) {
        const dep = pickFrom(rng, deps);
        target = depName(dep);
        baselineAttrs = depAttrsToKv(dep);
      } else {
        target = externalName(rng, knownDepNames);
      }
    } else {
      target = service.name;
    }

    const group = pickFrom(rng, attrGroups);
    const groupAttrs = isOutbound
      ? attrsForGroup(group, target, rng)
      : group === 'http'
        ? attrs({ 'http.request.method': 'GET', 'http.route': '/api' })
        : attrsForGroup(group, target, rng);

    const errDecision = errors[i];
    const errorAttrs =
      errDecision.isError && errDecision.httpStatus !== undefined
        ? attrs({ 'http.response.status_code': errDecision.httpStatus })
        : [];

    const extra = toggles.structured_attrs ? structuredAttrs() : [];

    const latencyMs = latencies[i];
    const durationNs = BigInt(Math.max(1, Math.round(latencyMs * 1_000_000)));
    const startMs = nowMs - latencyMs;
    const startNs = BigInt(Math.max(0, Math.round(startMs))) * 1_000_000n;

    spans[i] = buildSpan({
      name: isOutbound ? `${kindName.toLowerCase()} ${target}` : `${service.name} handler`,
      kind,
      startNs,
      durationNs,
      attrs: mergeAttrs(baselineAttrs, groupAttrs, errorAttrs, extra),
      status: errDecision.isError ? SpanStatusCode.ERROR : undefined,
    });
  }

  const effectiveServiceName = toggles.unknown_service_name
    ? `${service.name}-${unknownSuffix(rng)}`
    : service.name;

  const request = buildExportTraceRequest({
    serviceName: effectiveServiceName,
    spans,
    scopeName: 'trace-test-harness',
  });

  return { request, spans, latenciesMs: latencies, effectiveServiceName };
}

export function _internal() {
  return { pickWeighted, pickFrom };
}
