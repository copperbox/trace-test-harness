import type { MockServiceConfig } from '../types';

export interface RespondResult {
  statusCode: number;
  contentType: string;
  body: string;
}

export function renderDefault(config: MockServiceConfig): RespondResult {
  if (config.healthState === 'down') {
    return {
      statusCode: 503,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'down', healthy: false }),
    };
  }

  const dependencies = config.dependencies.map((dep) => {
    const out: Record<string, unknown> = {
      name: dep.name,
      type: dep.type,
      state: dep.state,
      healthy: dep.state === 'ok',
      latency_ms: dep.latencyMs,
      skipped: dep.skipped === true,
    };
    if (dep.errorMessage) {
      out.error_message = dep.errorMessage;
    }
    return out;
  });

  const body = {
    status: config.healthState,
    healthy: config.healthState === 'ok',
    latency_ms: config.latencyMs,
    dependencies,
  };

  return {
    statusCode: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  };
}
