import { z } from 'zod';

// Zod schemas used for runtime validation of repo inputs.

export const healthStateSchema = z.enum(['ok', 'warn', 'critical', 'down']);
export const latencyProfileSchema = z.enum([
  'baseline',
  'p95_spike',
  'p99_spike',
  'sustained_high',
  'recovery',
]);
export const latencyUnitSchema = z.enum(['ms', 's']);
export const spanKindSchema = z.enum(['SERVER', 'CLIENT', 'PRODUCER', 'CONSUMER', 'INTERNAL']);
export const attributeGroupSchema = z.enum(['http', 'db', 'messaging', 'rpc', 'custom']);
export const healthFormatSchema = z.enum(['default', 'schema', 'prometheus', 'otlp_only']);
export const depTypeSchema = z.enum([
  'rest',
  'grpc',
  'database',
  'cache',
  'message_queue',
  'other',
]);
export const scenarioStatusSchema = z.enum(['running', 'completed', 'aborted', 'failed']);

export const spanKindWeightsSchema = z.object({
  SERVER: z.number().min(0),
  CLIENT: z.number().min(0),
  PRODUCER: z.number().min(0),
  CONSUMER: z.number().min(0),
  INTERNAL: z.number().min(0),
});

export const toggleStateSchema = z.object({
  health_state: healthStateSchema,
  circuit_breaker_force_open: z.boolean(),
  skipped_deps: z.array(z.string()),
  latency_profile: latencyProfileSchema,
  latency_unit: latencyUnitSchema,
  histogram_enabled: z.boolean(),
  error_rate_pct: z.number().min(0).max(100),
  error_5xx_pct: z.number().min(0).max(100),
  error_4xx_pct: z.number().min(0).max(100),
  span_kinds: spanKindWeightsSchema,
  attribute_groups: z.array(attributeGroupSchema),
  structured_attrs: z.boolean(),
  unknown_service_name: z.boolean(),
  new_external_dep: z.boolean(),
  dep_name_for_match: z.string().nullable(),
  custom_metric_names: z.record(z.string()),
  partial_push: z.boolean(),
  spans_per_emit: z.number().int().min(1),
  force_rate_limit: z.boolean(),
});

export const schemaConfigSchema = z.record(z.unknown());
export const dependencyAttrsSchema = z.record(
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);

// Repo inputs

export const teamCreateSchema = z.object({
  name: z.string().min(1),
  depsera_api_key: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

export const teamUpdateSchema = z
  .object({
    name: z.string().min(1),
    depsera_api_key: z.string().nullable(),
    notes: z.string().nullable(),
  })
  .partial();

export const serviceCreateSchema = z.object({
  team_id: z.string().min(1),
  name: z.string().min(1),
  http_port: z.number().int().nullable().optional(),
  health_format: healthFormatSchema,
  schema_config: schemaConfigSchema.nullable().optional(),
  is_running: z.boolean().optional(),
  emit_interval_ms: z.number().int().min(1).optional(),
  toggles: toggleStateSchema,
});

export const serviceUpdateSchema = z
  .object({
    team_id: z.string().min(1),
    name: z.string().min(1),
    http_port: z.number().int().nullable(),
    health_format: healthFormatSchema,
    schema_config: schemaConfigSchema.nullable(),
    is_running: z.boolean(),
    emit_interval_ms: z.number().int().min(1),
    toggles: toggleStateSchema,
  })
  .partial();

export const dependencyCreateSchema = z.object({
  from_service_id: z.string().min(1),
  to_service_id: z.string().nullable().optional(),
  external_name: z.string().nullable().optional(),
  dep_type: depTypeSchema,
  attrs: dependencyAttrsSchema.nullable().optional(),
});

export const scenarioRunCreateSchema = z.object({
  scenario_key: z.string().min(1),
  params: z.record(z.unknown()).nullable().optional(),
});

export const pushLogAppendSchema = z.object({
  service_id: z.string().nullable(),
  endpoint: z.enum(['/v1/traces', '/v1/metrics']),
  status_code: z.number().int().nullable(),
  response_body: z.string().nullable(),
  span_count: z.number().int().nullable(),
  metric_count: z.number().int().nullable(),
});
