import type {
  AggregationTemporality,
  ExportMetricsServiceRequest,
  Gauge,
  Histogram,
  HistogramDataPoint,
  KeyValue,
  Metric,
  NumberDataPoint,
  ResourceMetrics,
  Sum,
} from './types';
import { attr, mergeAttrs } from './attrs';
import { dependencyLabels } from './attrs';

function nowNs(): string {
  return (BigInt(Date.now()) * 1_000_000n).toString();
}

function toNanoString(v: bigint | string | number | undefined): string {
  if (v === undefined) return nowNs();
  if (typeof v === 'string') return v;
  if (typeof v === 'bigint') return v.toString();
  return BigInt(Math.trunc(v)).toString();
}

function numberToDataPointValue(value: number): Pick<NumberDataPoint, 'asInt' | 'asDouble'> {
  return Number.isInteger(value)
    ? { asInt: value.toString() }
    : { asDouble: value };
}

export interface GaugeDataPointInput {
  labels: KeyValue[];
  value: number;
  timeUnixNano?: bigint | string | number;
  startTimeUnixNano?: bigint | string | number;
}

export interface BuildGaugeInput {
  name: string;
  unit?: string;
  description?: string;
  dataPoints: GaugeDataPointInput[];
}

export function buildGauge(input: BuildGaugeInput): Metric {
  const gauge: Gauge = {
    dataPoints: input.dataPoints.map((dp) => ({
      attributes: dp.labels,
      timeUnixNano: toNanoString(dp.timeUnixNano),
      ...(dp.startTimeUnixNano !== undefined
        ? { startTimeUnixNano: toNanoString(dp.startTimeUnixNano) }
        : {}),
      ...numberToDataPointValue(dp.value),
    })),
  };
  const metric: Metric = { name: input.name, gauge };
  if (input.unit) metric.unit = input.unit;
  if (input.description) metric.description = input.description;
  return metric;
}

export interface BuildSumInput {
  name: string;
  unit?: string;
  description?: string;
  isMonotonic?: boolean;
  aggregationTemporality?: AggregationTemporality;
  dataPoints: GaugeDataPointInput[];
}

export function buildSum(input: BuildSumInput): Metric {
  const sum: Sum = {
    dataPoints: input.dataPoints.map((dp) => ({
      attributes: dp.labels,
      timeUnixNano: toNanoString(dp.timeUnixNano),
      ...(dp.startTimeUnixNano !== undefined
        ? { startTimeUnixNano: toNanoString(dp.startTimeUnixNano) }
        : {}),
      ...numberToDataPointValue(dp.value),
    })),
    isMonotonic: input.isMonotonic ?? false,
    aggregationTemporality: input.aggregationTemporality ?? 2,
  };
  const metric: Metric = { name: input.name, sum };
  if (input.unit) metric.unit = input.unit;
  if (input.description) metric.description = input.description;
  return metric;
}

export interface HistogramDataPointInput {
  labels: KeyValue[];
  count: number;
  sum: number;
  bounds: number[];
  bucketCounts: number[];
  min?: number;
  max?: number;
  timeUnixNano?: bigint | string | number;
  startTimeUnixNano?: bigint | string | number;
}

export interface BuildHistogramInput {
  name: string;
  unit?: string;
  description?: string;
  aggregationTemporality?: AggregationTemporality;
  dataPoints: HistogramDataPointInput[];
}

export function buildHistogram(input: BuildHistogramInput): Metric {
  const histogram: Histogram = {
    dataPoints: input.dataPoints.map((dp): HistogramDataPoint => {
      const out: HistogramDataPoint = {
        attributes: dp.labels,
        timeUnixNano: toNanoString(dp.timeUnixNano),
        count: dp.count.toString(),
        sum: dp.sum,
        bucketCounts: dp.bucketCounts.map((b) => b.toString()),
        explicitBounds: dp.bounds,
      };
      if (dp.startTimeUnixNano !== undefined) {
        out.startTimeUnixNano = toNanoString(dp.startTimeUnixNano);
      }
      if (dp.min !== undefined) out.min = dp.min;
      if (dp.max !== undefined) out.max = dp.max;
      return out;
    }),
    aggregationTemporality: input.aggregationTemporality ?? 2,
  };
  const metric: Metric = { name: input.name, histogram };
  if (input.unit) metric.unit = input.unit;
  if (input.description) metric.description = input.description;
  return metric;
}

export interface BuildResourceMetricsInput {
  serviceName: string;
  serviceVersion?: string;
  resourceAttrs?: KeyValue[];
  scopeName?: string;
  scopeVersion?: string;
  metrics: Metric[];
}

export function buildResourceMetrics(input: BuildResourceMetricsInput): ResourceMetrics {
  const baseAttrs: KeyValue[] = [attr('service.name', input.serviceName)];
  if (input.serviceVersion) baseAttrs.push(attr('service.version', input.serviceVersion));
  const resourceAttributes = mergeAttrs(baseAttrs, input.resourceAttrs);

  const scope =
    input.scopeName || input.scopeVersion
      ? { name: input.scopeName, version: input.scopeVersion }
      : undefined;

  return {
    resource: { attributes: resourceAttributes },
    scopeMetrics: [
      {
        ...(scope ? { scope } : {}),
        metrics: input.metrics,
      },
    ],
  };
}

export interface BuildExportMetricsRequestInput {
  serviceName: string;
  serviceVersion?: string;
  resourceAttrs?: KeyValue[];
  scopeName?: string;
  scopeVersion?: string;
  metrics: Metric[];
}

export function buildExportMetricsRequest(
  input: BuildExportMetricsRequestInput,
): ExportMetricsServiceRequest {
  return {
    resourceMetrics: [buildResourceMetrics(input)],
  };
}

export interface DependencyHealthInput {
  name: string;
  type: string;
  impact?: string;
  description?: string;
  errorMessage?: string;
  state: 0 | 1 | 2;
  healthy: boolean;
  latencyMs: number;
  statusCode?: number;
  skipped?: boolean;
}

export interface DependencyHealthMetricsInput {
  deps: DependencyHealthInput[];
  timeUnixNano?: bigint | string | number;
}

export function dependencyHealthMetrics(input: DependencyHealthMetricsInput): Metric[] {
  const t = toNanoString(input.timeUnixNano);

  const labelsFor = (d: DependencyHealthInput): KeyValue[] =>
    dependencyLabels({
      name: d.name,
      type: d.type,
      impact: d.impact,
      description: d.description,
      errorMessage: d.errorMessage,
    });

  const statusPoints: GaugeDataPointInput[] = input.deps.map((d) => ({
    labels: labelsFor(d),
    value: d.state,
    timeUnixNano: t,
  }));

  const healthyPoints: GaugeDataPointInput[] = input.deps.map((d) => ({
    labels: labelsFor(d),
    value: d.healthy ? 1 : 0,
    timeUnixNano: t,
  }));

  const latencyPoints: GaugeDataPointInput[] = input.deps.map((d) => ({
    labels: labelsFor(d),
    value: d.latencyMs,
    timeUnixNano: t,
  }));

  const codePoints: GaugeDataPointInput[] = input.deps.map((d) => ({
    labels: labelsFor(d),
    value: d.statusCode ?? 0,
    timeUnixNano: t,
  }));

  const skippedPoints: GaugeDataPointInput[] = input.deps.map((d) => ({
    labels: labelsFor(d),
    value: d.skipped ? 1 : 0,
    timeUnixNano: t,
  }));

  return [
    buildGauge({ name: 'dependency.health.status', dataPoints: statusPoints }),
    buildGauge({ name: 'dependency.health.healthy', dataPoints: healthyPoints }),
    buildGauge({ name: 'dependency.health.latency', unit: 'ms', dataPoints: latencyPoints }),
    buildGauge({ name: 'dependency.health.code', dataPoints: codePoints }),
    buildGauge({ name: 'dependency.health.check_skipped', dataPoints: skippedPoints }),
  ];
}
