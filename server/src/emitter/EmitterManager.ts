import type Database from 'better-sqlite3';
import { getDb } from '../db';
import { createServicesRepo } from '../db/servicesRepo';
import { createTeamsRepo } from '../db/teamsRepo';
import { createDependenciesRepo } from '../db/dependenciesRepo';
import { getHostRegistry } from '../mockServer';
import type { HostRegistry } from '../mockServer/HostRegistry';
import { pushTraces, pushMetrics } from '../depseraClient';
import type {
  DependencyType,
  MockDependency,
  MockServiceConfig,
} from '../mockServer/types';
import type { Dependency, Service, Team, ToggleState, DepType } from '../db/types';
import { ServiceEmitter, type TickResult } from './ServiceEmitter';

export interface EmitterInject {
  pushTracesFn?: typeof pushTraces;
  pushMetricsFn?: typeof pushMetrics;
  rng?: () => number;
  now?: () => number;
}

interface ManagerOpts {
  hostRegistry?: HostRegistry;
  dbProvider?: () => Database.Database;
  emitterInject?: EmitterInject;
}

const DEP_TYPE_MAP: Record<DepType, DependencyType> = {
  rest: 'rest',
  grpc: 'grpc',
  database: 'database',
  cache: 'cache',
  message_queue: 'message_queue',
  other: 'other',
};

function depToMock(dep: Dependency, toggles: ToggleState): MockDependency {
  const skipped = toggles.skipped_deps.includes(dep.id);
  const baseState =
    toggles.health_state === 'critical' || toggles.health_state === 'down'
      ? 'critical'
      : toggles.health_state === 'warn'
        ? 'warn'
        : 'ok';
  return {
    name: dep.external_name ?? dep.to_service_id ?? dep.id,
    type: DEP_TYPE_MAP[dep.dep_type],
    state: baseState,
    latencyMs: 5,
    skipped,
  };
}

function toMockConfig(service: Service, deps: Dependency[]): MockServiceConfig {
  return {
    serviceId: service.id,
    serviceName: service.name,
    port: service.http_port ?? 0,
    format: service.health_format,
    healthState: service.toggles.health_state,
    latencyMs: 5,
    dependencies: deps.map((d) => depToMock(d, service.toggles)),
    schemaConfig: service.schema_config ?? undefined,
  };
}

export class EmitterManager {
  private emitters = new Map<string, ServiceEmitter>();
  private readonly registry: HostRegistry;
  private readonly dbProvider: () => Database.Database;
  private readonly emitterInject: EmitterInject;

  constructor(opts: ManagerOpts = {}) {
    this.registry = opts.hostRegistry ?? getHostRegistry();
    this.dbProvider = opts.dbProvider ?? getDb;
    this.emitterInject = opts.emitterInject ?? {};
  }

  async startService(serviceId: string): Promise<void> {
    const { service, team, deps } = this.loadFromDb(serviceId);

    let emitter = this.emitters.get(serviceId);
    if (!emitter) {
      emitter = new ServiceEmitter({ service, team, deps, inject: this.emitterInject });
      this.emitters.set(serviceId, emitter);
    } else {
      emitter.updateConfig({ service, team, deps });
    }

    if (service.health_format !== 'otlp_only') {
      const port = service.http_port ?? this.registry.allocatePort();
      await this.registry.ensureHost(toMockConfig({ ...service, http_port: port }, deps));
      if (service.http_port === null) {
        createServicesRepo(this.dbProvider()).update(service.id, { http_port: port });
      }
    }

    emitter.start();
    createServicesRepo(this.dbProvider()).setRunning(service.id, true);
  }

  async stopService(serviceId: string): Promise<void> {
    const emitter = this.emitters.get(serviceId);
    if (emitter) {
      await emitter.stop();
      this.emitters.delete(serviceId);
    }
    await this.registry.stopHost(serviceId);
    try {
      createServicesRepo(this.dbProvider()).setRunning(serviceId, false);
    } catch {
      // db may already be closed during shutdown
    }
  }

  async updateService(serviceId: string): Promise<void> {
    const emitter = this.emitters.get(serviceId);
    if (!emitter) return;
    const { service, team, deps } = this.loadFromDb(serviceId);
    emitter.updateConfig({ service, team, deps });
    if (service.health_format === 'otlp_only') {
      await this.registry.stopHost(serviceId);
    } else {
      const port = service.http_port ?? this.registry.allocatePort();
      await this.registry.ensureHost(toMockConfig({ ...service, http_port: port }, deps));
    }
  }

  async runBurst(
    serviceId: string,
    opts: { spanCount: number; overrideToggles?: Partial<ToggleState> },
  ): Promise<TickResult> {
    let emitter = this.emitters.get(serviceId);
    if (!emitter) {
      const { service, team, deps } = this.loadFromDb(serviceId);
      emitter = new ServiceEmitter({ service, team, deps, inject: this.emitterInject });
      this.emitters.set(serviceId, emitter);
    }
    return emitter.fireBurst(opts);
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.emitters.keys());
    await Promise.all(ids.map((id) => this.stopService(id)));
  }

  list(): Array<{ serviceId: string; isRunning: boolean; tickIndex: number }> {
    return Array.from(this.emitters.entries()).map(([serviceId, e]) => {
      const state = e.getState();
      return { serviceId, isRunning: state.isRunning, tickIndex: state.tickIndex };
    });
  }

  get(serviceId: string): ServiceEmitter | undefined {
    return this.emitters.get(serviceId);
  }

  private loadFromDb(serviceId: string): { service: Service; team: Team; deps: Dependency[] } {
    const db = this.dbProvider();
    const service = createServicesRepo(db).get(serviceId);
    if (!service) throw new Error(`service not found: ${serviceId}`);
    const team = createTeamsRepo(db).get(service.team_id);
    if (!team) throw new Error(`team not found: ${service.team_id}`);
    const deps = createDependenciesRepo(db).list({ fromServiceId: serviceId });
    return { service, team, deps };
  }
}

let singleton: EmitterManager | null = null;

export function getEmitterManager(): EmitterManager {
  if (!singleton) singleton = new EmitterManager();
  return singleton;
}

export function __resetEmitterManagerForTests(): void {
  singleton = null;
}
