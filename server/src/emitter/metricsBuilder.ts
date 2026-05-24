import type { ExportMetricsServiceRequest, Metric } from '../otlp/types';
import {
  buildExportMetricsRequest,
  buildHistogram,
  dependencyHealthMetrics,
} from '../otlp';
import { convertUnit, histogramFromSamples } from './profiles';
import type {
  Dependency,
  HealthState,
  Service,
  ToggleState,
} from '../db/types';

function depDisplayName(dep: Dependency): string {
  return dep.external_name ?? dep.to_service_id ?? dep.id;
}

function stateForDep(
  dep: Dependency,
  toggles: ToggleState,
  serviceHealth: HealthState,
): { state: 0 | 1 | 2; healthy: boolean; skipped: boolean } {
  const skipped = toggles.skipped_deps.includes(dep.id);
  if (skipped) return { state: 0, healthy: true, skipped: true };
  if (serviceHealth === 'critical' || serviceHealth === 'down') {
    return { state: 2, healthy: false, skipped: false };
  }
  if (serviceHealth === 'warn') {
    return { state: 1, healthy: true, skipped: false };
  }
  return { state: 0, healthy: true, skipped: false };
}

function renameMetric(metric: Metric, map: Record<string, string>): Metric {
  const renamed = map[metric.name];
  if (!renamed) return metric;
  return { ...metric, name: renamed };
}

function dropPartial(metrics: Metric[]): Metric[] {
  // Keep status + healthy + latency; drop code + check_skipped to exercise DPS-104 partial push.
  const keep = new Set([
    'dependency.health.status',
    'dependency.health.healthy',
    'dependency.health.latency',
  ]);
  return metrics
    .filter((m) => keep.has(m.name))
    .map((m) => {
      if (m.gauge && m.gauge.dataPoints.length > 1) {
        return { ...m, gauge: { dataPoints: m.gauge.dataPoints.slice(0, 1) } };
      }
      return m;
    });
}

export interface BuildTickMetricsInput {
  service: Service;
  deps: Dependency[];
  toggles: ToggleState;
  latenciesMs: number[];
  effectiveServiceName: string;
}

export function buildTickMetrics(input: BuildTickMetricsInput): ExportMetricsServiceRequest {
  const { service, deps, toggles, latenciesMs, effectiveServiceName } = input;

  const depInputs = deps.map((d) => {
    const s = stateForDep(d, toggles, toggles.health_state);
    return {
      name: depDisplayName(d),
      type: d.dep_type,
      state: s.state,
      healthy: s.healthy,
      latencyMs: latenciesMs.length > 0 ? latenciesMs[0] : 0,
      skipped: s.skipped,
    };
  });

  let metrics: Metric[] = dependencyHealthMetrics({ deps: depInputs });

  if (toggles.histogram_enabled && latenciesMs.length > 0) {
    const samples = latenciesMs.map((ms) => convertUnit(ms, toggles.latency_unit));
    const shape = histogramFromSamples(samples);
    metrics.push(
      buildHistogram({
        name: 'dependency.health.latency.histogram',
        unit: toggles.latency_unit,
        dataPoints: [
          {
            labels: [],
            count: shape.count,
            sum: shape.sum,
            bounds: shape.bounds,
            bucketCounts: shape.bucketCounts,
            min: shape.min,
            max: shape.max,
          },
        ],
      }),
    );
  }

  if (Object.keys(toggles.custom_metric_names).length > 0) {
    metrics = metrics.map((m) => renameMetric(m, toggles.custom_metric_names));
  }

  if (toggles.partial_push) {
    metrics = dropPartial(metrics);
  }

  return buildExportMetricsRequest({
    serviceName: effectiveServiceName,
    metrics,
    scopeName: 'trace-test-harness',
  });
}
