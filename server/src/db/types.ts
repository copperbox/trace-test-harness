// Row shapes for harness SQLite tables. Public types — no zod imports.

export interface Team {
  id: string;
  name: string;
  depsera_api_key: string | null;
  notes: string | null;
}

export type HealthFormat = 'default' | 'schema' | 'prometheus' | 'otlp_only';

export interface Service {
  id: string;
  team_id: string;
  name: string;
  http_port: number | null;
  health_format: HealthFormat;
  schema_config: SchemaConfig | null;
  is_running: boolean;
  emit_interval_ms: number;
  toggles: ToggleState;
}

export type DepType = 'rest' | 'grpc' | 'database' | 'cache' | 'message_queue' | 'other';

export interface Dependency {
  id: string;
  from_service_id: string;
  to_service_id: string | null;
  external_name: string | null;
  dep_type: DepType;
  attrs: DependencyAttrs | null;
}

export type ScenarioStatus = 'running' | 'completed' | 'aborted' | 'failed';

export interface ScenarioRun {
  id: string;
  scenario_key: string;
  started_at: number;
  ended_at: number | null;
  status: ScenarioStatus | null;
  params: Record<string, unknown> | null;
  log: ScenarioLogEntry[] | null;
}

export interface ScenarioLogEntry {
  at: number;
  message: string;
  data?: Record<string, unknown>;
}

export interface PushLogEntry {
  id: number;
  service_id: string | null;
  endpoint: '/v1/traces' | '/v1/metrics';
  status_code: number | null;
  response_body: string | null;
  emitted_at: number;
  span_count: number | null;
  metric_count: number | null;
}

// ----- JSON sub-shapes -----

export type HealthState = 'ok' | 'warn' | 'critical' | 'down';
export type LatencyProfile = 'baseline' | 'p95_spike' | 'p99_spike' | 'sustained_high' | 'recovery';
export type LatencyUnit = 'ms' | 's';
export type SpanKind = 'SERVER' | 'CLIENT' | 'PRODUCER' | 'CONSUMER' | 'INTERNAL';
export type AttributeGroup = 'http' | 'db' | 'messaging' | 'rpc' | 'custom';

export interface SpanKindWeights {
  SERVER: number;
  CLIENT: number;
  PRODUCER: number;
  CONSUMER: number;
  INTERNAL: number;
}

export interface ToggleState {
  // Health & state
  health_state: HealthState;
  circuit_breaker_force_open: boolean;
  skipped_deps: string[];

  // Latency
  latency_profile: LatencyProfile;
  latency_unit: LatencyUnit;
  histogram_enabled: boolean;

  // Errors
  error_rate_pct: number;
  error_5xx_pct: number;
  error_4xx_pct: number;

  // Span shape
  span_kinds: SpanKindWeights;
  attribute_groups: AttributeGroup[];
  structured_attrs: boolean;

  // Discovery
  unknown_service_name: boolean;
  new_external_dep: boolean;
  dep_name_for_match: string | null;

  // Schema / mapping
  custom_metric_names: Record<string, string>;
  partial_push: boolean;

  // Volume / rate
  spans_per_emit: number;
  force_rate_limit: boolean;
}

// Mirrors depsera MetricSchemaConfig (loose — full shape lives in depsera).
export interface SchemaConfig {
  metric_mappings?: Record<string, string>;
  attribute_mappings?: Record<string, string>;
  [key: string]: unknown;
}

export interface DependencyAttrs {
  // Free-form OTLP attributes merged into emitted spans on this edge.
  [key: string]: string | number | boolean | null;
}
