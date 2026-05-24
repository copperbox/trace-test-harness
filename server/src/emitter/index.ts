export { ServiceEmitter } from './ServiceEmitter';
export type {
  TickResult,
  TickPushResult,
  TickMetricsResult,
  ServiceEmitterOpts,
  ServiceEmitterDeps,
} from './ServiceEmitter';
export {
  EmitterManager,
  getEmitterManager,
  __resetEmitterManagerForTests,
} from './EmitterManager';
export type { EmitterInject } from './EmitterManager';
export { runBurst } from './bursts';
export type { BurstOpts } from './bursts';
export { buildTickSpans } from './spanBuilder';
export type { BuildTickSpansInput, BuildTickSpansResult } from './spanBuilder';
export { buildTickMetrics } from './metricsBuilder';
export type { BuildTickMetricsInput } from './metricsBuilder';
export {
  sampleLatencyMs,
  sampleLatencyBatch,
  histogramFromSamples,
  convertUnit,
} from './profiles';
export { rollErrorDecision, rollErrorBatch } from './errors';
