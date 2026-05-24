import type { MockServiceConfig, DependencyState } from '../types';
import type { RespondResult } from './default';

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function stateToGauge(state: DependencyState): number {
  if (state === 'ok') return 0;
  if (state === 'warn') return 1;
  return 2;
}

export function renderPrometheus(config: MockServiceConfig): RespondResult {
  const serviceHealthy = config.healthState === 'ok' ? 1 : 0;
  const lines: string[] = [];

  lines.push('# HELP service_healthy Whether the service itself is healthy');
  lines.push('# TYPE service_healthy gauge');
  lines.push(`service_healthy ${serviceHealthy}`);
  lines.push('# HELP dependency_health Health of dependency');
  lines.push('# TYPE dependency_health gauge');

  for (const dep of config.dependencies) {
    const n = escapeLabel(dep.name);
    const t = escapeLabel(dep.type);
    lines.push(
      `dependency_health{name="${n}",type="${t}"} ${stateToGauge(dep.state)}`,
    );
  }

  lines.push('# HELP dependency_latency_ms Latency of dependency in ms');
  lines.push('# TYPE dependency_latency_ms gauge');
  for (const dep of config.dependencies) {
    const n = escapeLabel(dep.name);
    const t = escapeLabel(dep.type);
    lines.push(`dependency_latency_ms{name="${n}",type="${t}"} ${dep.latencyMs}`);
  }

  const statusCode = config.healthState === 'down' ? 503 : 200;

  return {
    statusCode,
    contentType: 'text/plain; version=0.0.4',
    body: lines.join('\n') + '\n',
  };
}
