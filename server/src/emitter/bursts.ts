import type { ServiceEmitter, TickResult } from './ServiceEmitter';
import type { ToggleState } from '../db/types';

export interface BurstOpts {
  spanCount: number;
  overrideToggles?: Partial<ToggleState>;
}

export function runBurst(emitter: ServiceEmitter, opts: BurstOpts): Promise<TickResult> {
  return emitter.fireBurst(opts);
}
