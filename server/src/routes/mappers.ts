// DB row -> API response mappers. snake_case in, camelCase out.

import type { Team, Service, Dependency, ScenarioRun, PushLogEntry } from '../db/types';

export interface TeamRecord {
  id: string;
  name: string;
  notes: string | null;
  hasApiKey: boolean;
  apiKeyHint: string | null;
}

export function toTeamRecord(t: Team): TeamRecord {
  return {
    id: t.id,
    name: t.name,
    notes: t.notes,
    hasApiKey: t.depsera_api_key !== null && t.depsera_api_key.length > 0,
    apiKeyHint: apiKeyHint(t.depsera_api_key),
  };
}

export function apiKeyHint(key: string | null): string | null {
  if (!key) return null;
  const tail = key.slice(-4);
  return `dps_••••${tail}`;
}

export interface ServiceRecord {
  id: string;
  teamId: string;
  name: string;
  httpPort: number | null;
  healthFormat: Service['health_format'];
  isRunning: boolean;
  emitIntervalMs: number;
}

export function toServiceRecord(s: Service): ServiceRecord {
  return {
    id: s.id,
    teamId: s.team_id,
    name: s.name,
    httpPort: s.http_port,
    healthFormat: s.health_format,
    isRunning: s.is_running,
    emitIntervalMs: s.emit_interval_ms,
  };
}

export interface DependencyRecord {
  id: string;
  fromServiceId: string;
  toServiceId: string | null;
  externalName: string | null;
  depType: Dependency['dep_type'];
}

export function toDependencyRecord(d: Dependency): DependencyRecord {
  return {
    id: d.id,
    fromServiceId: d.from_service_id,
    toServiceId: d.to_service_id,
    externalName: d.external_name,
    depType: d.dep_type,
  };
}

export interface ScenarioRunRecord {
  id: string;
  scenarioKey: string;
  startedAt: number;
  endedAt: number | null;
  status: ScenarioRun['status'];
  params: Record<string, unknown> | null;
  log: ScenarioRun['log'];
}

export function toScenarioRunRecord(r: ScenarioRun): ScenarioRunRecord {
  return {
    id: r.id,
    scenarioKey: r.scenario_key,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    status: r.status,
    params: r.params,
    log: r.log,
  };
}

export interface PushLogRecord {
  id: number;
  serviceId: string | null;
  endpoint: PushLogEntry['endpoint'];
  statusCode: number | null;
  responseBody: string | null;
  emittedAt: number;
  spanCount: number | null;
  metricCount: number | null;
}

export function toPushLogRecord(p: PushLogEntry): PushLogRecord {
  return {
    id: p.id,
    serviceId: p.service_id,
    endpoint: p.endpoint,
    statusCode: p.status_code,
    responseBody: p.response_body,
    emittedAt: p.emitted_at,
    spanCount: p.span_count,
    metricCount: p.metric_count,
  };
}
