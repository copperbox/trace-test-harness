import type { AnyValue, KeyValue } from './types';

export function toAnyValue(value: unknown): AnyValue {
  if (value === null || value === undefined) {
    return { stringValue: '' };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { boolValue: value };
  if (typeof value === 'bigint') return { intValue: value.toString() };
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? { intValue: value.toString() }
      : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toAnyValue) } };
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    return {
      kvlistValue: {
        values: entries.map(([k, v]) => ({ key: k, value: toAnyValue(v) })),
      },
    };
  }
  return { stringValue: String(value) };
}

export function attr(key: string, value: unknown): KeyValue {
  return { key, value: toAnyValue(value) };
}

export function attrs(record: Record<string, unknown>): KeyValue[] {
  const out: KeyValue[] = [];
  for (const [k, v] of Object.entries(record)) {
    if (v === undefined) continue;
    out.push(attr(k, v));
  }
  return out;
}

export function mergeAttrs(...groups: (KeyValue[] | undefined)[]): KeyValue[] {
  const seen = new Map<string, KeyValue>();
  for (const g of groups) {
    if (!g) continue;
    for (const kv of g) seen.set(kv.key, kv);
  }
  return Array.from(seen.values());
}

export interface HttpClientAttrsInput {
  method: string;
  urlFull: string;
  status?: number;
  peerService?: string;
}

export function httpClientAttrs(input: HttpClientAttrsInput): KeyValue[] {
  return attrs({
    'http.request.method': input.method,
    'url.full': input.urlFull,
    'http.response.status_code': input.status,
    'peer.service': input.peerService,
  });
}

export interface HttpServerAttrsInput {
  method: string;
  route: string;
  status?: number;
}

export function httpServerAttrs(input: HttpServerAttrsInput): KeyValue[] {
  return attrs({
    'http.request.method': input.method,
    'http.route': input.route,
    'http.response.status_code': input.status,
  });
}

export interface DbAttrsInput {
  system: string;
  statement?: string;
  name?: string;
  operation?: string;
}

export function dbAttrs(input: DbAttrsInput): KeyValue[] {
  return attrs({
    'db.system': input.system,
    'db.statement': input.statement,
    'db.name': input.name,
    'db.operation': input.operation,
  });
}

export interface MessagingAttrsInput {
  system: string;
  destination?: string;
  operation?: string;
}

export function messagingAttrs(input: MessagingAttrsInput): KeyValue[] {
  return attrs({
    'messaging.system': input.system,
    'messaging.destination.name': input.destination,
    'messaging.operation': input.operation,
  });
}

export interface RpcAttrsInput {
  system: string;
  service?: string;
  method?: string;
}

export function rpcAttrs(input: RpcAttrsInput): KeyValue[] {
  return attrs({
    'rpc.system': input.system,
    'rpc.service': input.service,
    'rpc.method': input.method,
  });
}

export interface ServerAddressAttrsInput {
  address: string;
  port?: number;
}

export function serverAddressAttrs(input: ServerAddressAttrsInput): KeyValue[] {
  return attrs({
    'server.address': input.address,
    'server.port': input.port,
  });
}

export interface DependencyLabelsInput {
  name: string;
  type: string;
  impact?: string;
  description?: string;
  errorMessage?: string;
}

export function dependencyLabels(input: DependencyLabelsInput): KeyValue[] {
  return attrs({
    'dependency.name': input.name,
    'dependency.type': input.type,
    'dependency.impact': input.impact,
    'dependency.description': input.description,
    'dependency.error_message': input.errorMessage,
  });
}
