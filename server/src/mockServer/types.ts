export type HealthFormat = 'default' | 'schema' | 'prometheus' | 'otlp_only';

export type HealthState = 'ok' | 'warn' | 'critical' | 'down';

export type DependencyType =
  | 'rest'
  | 'grpc'
  | 'database'
  | 'cache'
  | 'message_queue'
  | 'other';

export type DependencyState = 'ok' | 'warn' | 'critical';

export interface MockDependency {
  name: string;
  type: DependencyType;
  state: DependencyState;
  latencyMs: number;
  skipped?: boolean;
  errorMessage?: string;
}

export interface MockServiceConfig {
  serviceId: string;
  serviceName: string;
  port: number;
  format: HealthFormat;
  healthState: HealthState;
  latencyMs: number;
  dependencies: MockDependency[];
  schemaConfig?: unknown;
}
