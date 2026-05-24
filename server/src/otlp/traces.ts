import { randomBytes } from 'node:crypto';
import type {
  ExportTraceServiceRequest,
  KeyValue,
  ResourceSpans,
  Span,
  SpanKindValue,
  SpanStatus,
  StatusCodeValue,
} from './types';
import { attr, mergeAttrs } from './attrs';

export const SpanKind = {
  INTERNAL: 1,
  SERVER: 2,
  CLIENT: 3,
  PRODUCER: 4,
  CONSUMER: 5,
} as const satisfies Record<string, SpanKindValue>;

export const SpanStatusCode = {
  UNSET: 0,
  OK: 1,
  ERROR: 2,
} as const satisfies Record<string, StatusCodeValue>;

function toHex(bytes: number): string {
  return randomBytes(bytes).toString('hex');
}

export function genTraceId(): string {
  return toHex(16);
}

export function genSpanId(): string {
  return toHex(8);
}

function toNanoString(v: bigint | string | number): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'bigint') return v.toString();
  return BigInt(Math.trunc(v)).toString();
}

function addNanos(start: bigint | string | number, duration: bigint | string | number): string {
  const s = typeof start === 'bigint' ? start : BigInt(typeof start === 'string' ? start : Math.trunc(start));
  const d = typeof duration === 'bigint' ? duration : BigInt(typeof duration === 'string' ? duration : Math.trunc(duration));
  return (s + d).toString();
}

export interface BuildSpanInput {
  name: string;
  kind: SpanKindValue;
  startNs: bigint | string | number;
  durationNs: bigint | string | number;
  traceId?: string;
  spanId?: string;
  parentSpanId?: string;
  attrs?: KeyValue[];
  status?: StatusCodeValue;
  statusMessage?: string;
}

export function buildSpan(input: BuildSpanInput): Span {
  const span: Span = {
    traceId: input.traceId ?? genTraceId(),
    spanId: input.spanId ?? genSpanId(),
    name: input.name,
    kind: input.kind,
    startTimeUnixNano: toNanoString(input.startNs),
    endTimeUnixNano: addNanos(input.startNs, input.durationNs),
    attributes: input.attrs ?? [],
  };
  if (input.parentSpanId) span.parentSpanId = input.parentSpanId;
  if (input.status === 1 || input.status === 2) {
    const status: SpanStatus = { code: input.status };
    if (input.statusMessage) status.message = input.statusMessage;
    span.status = status;
  }
  return span;
}

export interface BuildResourceSpansInput {
  serviceName: string;
  serviceVersion?: string;
  resourceAttrs?: KeyValue[];
  scopeName?: string;
  scopeVersion?: string;
  spans: Span[];
}

export function buildResourceSpans(input: BuildResourceSpansInput): ResourceSpans {
  const baseAttrs: KeyValue[] = [attr('service.name', input.serviceName)];
  if (input.serviceVersion) baseAttrs.push(attr('service.version', input.serviceVersion));
  const resourceAttributes = mergeAttrs(baseAttrs, input.resourceAttrs);

  const scope =
    input.scopeName || input.scopeVersion
      ? { name: input.scopeName, version: input.scopeVersion }
      : undefined;

  return {
    resource: { attributes: resourceAttributes },
    scopeSpans: [
      {
        ...(scope ? { scope } : {}),
        spans: input.spans,
      },
    ],
  };
}

export interface BuildExportTraceRequestInput {
  serviceName: string;
  serviceVersion?: string;
  resourceAttrs?: KeyValue[];
  scopeName?: string;
  scopeVersion?: string;
  spans: Span[];
}

export function buildExportTraceRequest(
  input: BuildExportTraceRequestInput,
): ExportTraceServiceRequest {
  return {
    resourceSpans: [buildResourceSpans(input)],
  };
}

export function byteSize(payload: unknown): number {
  return Buffer.byteLength(JSON.stringify(payload), 'utf8');
}
