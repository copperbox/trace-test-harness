import type { MockServiceConfig } from '../types';
import { renderDefault, type RespondResult } from './default';

interface SchemaFieldMapping {
  state?: string;
  healthy?: string;
  latency_ms?: string;
  status_code?: string;
  skipped?: string;
  name?: string;
  type?: string;
  error_message?: string;
  status?: string;
  dependencies?: string;
}

interface SchemaConfigShape {
  fields?: SchemaFieldMapping;
  dependency_fields?: SchemaFieldMapping;
  service_fields?: SchemaFieldMapping;
}

export function renderSchema(config: MockServiceConfig): RespondResult {
  if (config.schemaConfig == null) {
    const fallback = renderDefault(config);
    return {
      ...fallback,
      contentType: 'application/json; x-warning="schema-config-missing"',
    };
  }

  const cfg = config.schemaConfig as SchemaConfigShape;
  const svcMap = cfg.service_fields ?? cfg.fields ?? {};
  const depMap = cfg.dependency_fields ?? cfg.fields ?? {};

  if (config.healthState === 'down') {
    const downBody: Record<string, unknown> = {};
    downBody[svcMap.status ?? 'status'] = 'down';
    downBody[svcMap.healthy ?? 'healthy'] = false;
    return {
      statusCode: 503,
      contentType: 'application/json',
      body: JSON.stringify(downBody),
    };
  }

  const dependencies = config.dependencies.map((dep) => {
    const out: Record<string, unknown> = {};
    out[depMap.name ?? 'name'] = dep.name;
    out[depMap.type ?? 'type'] = dep.type;
    out[depMap.state ?? 'state'] = dep.state;
    out[depMap.healthy ?? 'healthy'] = dep.state === 'ok';
    out[depMap.latency_ms ?? 'latency_ms'] = dep.latencyMs;
    out[depMap.skipped ?? 'skipped'] = dep.skipped === true;
    if (dep.errorMessage) {
      out[depMap.error_message ?? 'error_message'] = dep.errorMessage;
    }
    return out;
  });

  const body: Record<string, unknown> = {};
  body[svcMap.status ?? 'status'] = config.healthState;
  body[svcMap.healthy ?? 'healthy'] = config.healthState === 'ok';
  body[svcMap.latency_ms ?? 'latency_ms'] = config.latencyMs;
  body[svcMap.dependencies ?? 'dependencies'] = dependencies;

  return {
    statusCode: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  };
}
