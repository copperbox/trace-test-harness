export { MockServiceHost } from './MockServiceHost';
export { HostRegistry } from './HostRegistry';
export type {
  HealthFormat,
  HealthState,
  DependencyType,
  DependencyState,
  MockDependency,
  MockServiceConfig,
} from './types';

import { HostRegistry } from './HostRegistry';

let singleton: HostRegistry | null = null;

export function getHostRegistry(): HostRegistry {
  if (!singleton) singleton = new HostRegistry();
  return singleton;
}

export function __resetHostRegistryForTests(): void {
  singleton = null;
}
