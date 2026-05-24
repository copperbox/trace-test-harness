export type Team = {
  id: string;
  name: string;
  notes?: string | null;
  hasApiKey: boolean;
  apiKeyHint?: string | null;
};

export type CreateTeamInput = {
  name: string;
  notes?: string;
};

export type UpdateTeamInput = {
  name?: string;
  notes?: string;
};

export type HealthFormat = 'default' | 'schema' | 'prometheus' | 'otlp_only';

export type ServiceRecord = {
  id: string;
  teamId: string;
  name: string;
  httpPort: number | null;
  healthFormat: HealthFormat;
  isRunning: boolean;
  emitIntervalMs: number;
  // toggles/schemaConfig intentionally omitted from the topology view — those live on Service Detail page (workstream L)
};

export type CreateServiceInput = {
  teamId: string;
  name: string;
  healthFormat?: HealthFormat;
  emitIntervalMs?: number;
};

export type UpdateServiceInput = Partial<{
  name: string;
  teamId: string;
  healthFormat: HealthFormat;
  emitIntervalMs: number;
}>;

export type DependencyType = 'rest' | 'grpc' | 'database' | 'cache' | 'message_queue' | 'other';

export type DependencyRecord = {
  id: string;
  fromServiceId: string;
  toServiceId: string | null; // null = external
  externalName: string | null;
  depType: DependencyType;
};

export type CreateDependencyInput = {
  fromServiceId: string;
  toServiceId?: string;
  externalName?: string;
  depType: DependencyType;
};

export type TopologySnapshot = {
  teams: Team[];
  services: ServiceRecord[];
  dependencies: DependencyRecord[];
};

export type PresetSummary = {
  key: string;
  name: string;
  description?: string;
};

// ----- Toggle state (mirrors server/src/db/types.ts ToggleState) -----

export type HealthState = 'ok' | 'warn' | 'critical' | 'down';
export type LatencyProfile = 'baseline' | 'p95_spike' | 'p99_spike' | 'sustained_high' | 'recovery';
export type LatencyUnit = 'ms' | 's';
export type SpanKind = 'SERVER' | 'CLIENT' | 'PRODUCER' | 'CONSUMER' | 'INTERNAL';
export type AttributeGroup = 'http' | 'db' | 'messaging' | 'rpc' | 'custom';

export type SpanKindWeights = {
  SERVER: number;
  CLIENT: number;
  PRODUCER: number;
  CONSUMER: number;
  INTERNAL: number;
};

export type ToggleState = {
  health_state: HealthState;
  circuit_breaker_force_open: boolean;
  skipped_deps: string[];

  latency_profile: LatencyProfile;
  latency_unit: LatencyUnit;
  histogram_enabled: boolean;

  error_rate_pct: number;
  error_5xx_pct: number;
  error_4xx_pct: number;

  span_kinds: SpanKindWeights;
  attribute_groups: AttributeGroup[];
  structured_attrs: boolean;

  unknown_service_name: boolean;
  new_external_dep: boolean;
  dep_name_for_match: string | null;

  custom_metric_names: Record<string, string>;
  partial_push: boolean;

  spans_per_emit: number;
  force_rate_limit: boolean;
};

export type BurstRequest = {
  spanCount: number;
  overrideToggles?: Partial<ToggleState>;
};

export type BurstResponse = {
  ok: true;
  tickResult: unknown;
};

// ----- Scenarios -----

export type ScenarioParamKind = 'serviceId' | 'number' | 'string' | 'boolean';

export type ScenarioParam = {
  key: string;
  label: string;
  kind: ScenarioParamKind;
  default?: unknown;
  description?: string;
};

export type ScenarioSummary = {
  key: string;
  name: string;
  description: string;
  params: ScenarioParam[];
};

export type ScenarioRunStatus = 'running' | 'completed' | 'aborted' | 'failed';

export type ScenarioRunLogEntry = {
  ts: number;
  event: string;
  data?: Record<string, unknown>;
};

export type ScenarioRun = {
  id: string;
  scenarioKey: string;
  startedAt: number;
  endedAt: number | null;
  status: ScenarioRunStatus;
  params: Record<string, unknown>;
  log: ScenarioRunLogEntry[];
};

// ----- Activity / push log -----

export type PushEndpoint = '/v1/traces' | '/v1/metrics';

export type PushLogEntry = {
  id: number;
  serviceId: string | null;
  endpoint: PushEndpoint;
  statusCode: number;
  responseBody: string | null;
  emittedAt: number;
  spanCount: number | null;
  metricCount: number | null;
};
