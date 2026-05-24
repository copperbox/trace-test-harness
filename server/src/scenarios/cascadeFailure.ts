import { createServicesRepo, createDependenciesRepo } from '../db';
import type { HealthState } from '../db/types';
import { bfsReverseFrom } from './graphOps';
import type { ScenarioDef } from './types';

export const cascadeFailure: ScenarioDef = {
  key: 'cascade-failure',
  name: 'Cascade Failure',
  description:
    'Flip a seed service to a failing health_state, then walk reverse-edges and flip each caller layer-by-layer.',
  params: [
    { key: 'seedServiceId', label: 'Seed service', kind: 'serviceId' },
    { key: 'hopDelayMs', label: 'Hop delay (ms)', kind: 'number', default: 5000 },
    {
      key: 'severity',
      label: 'Severity',
      kind: 'string',
      default: 'critical',
      description: "'critical' | 'down'",
    },
  ],
  run: async (ctx) => {
    const seed = String(ctx.params.seedServiceId ?? '');
    if (!seed) throw new Error('seedServiceId is required');
    const hopDelayMs = Number(ctx.params.hopDelayMs ?? 5000);
    const severityRaw = String(ctx.params.severity ?? 'critical');
    const severity: HealthState = severityRaw === 'down' ? 'down' : 'critical';

    const services = createServicesRepo(ctx.db);
    const deps = createDependenciesRepo(ctx.db).list();
    const layers = bfsReverseFrom(seed, deps);

    ctx.log('start', { seed, severity, layerCount: layers.length, hopDelayMs });

    for (let i = 0; i < layers.length; i++) {
      if (ctx.signal.aborted) return;
      const layer = layers[i];
      for (const id of layer) {
        const svc = services.get(id);
        if (!svc) {
          ctx.log('missing-service', { id });
          continue;
        }
        const next = { ...svc.toggles, health_state: severity };
        services.update(id, { toggles: next });
        await ctx.emitterMgr.updateService(id);
        ctx.log('flip', { hop: i, serviceId: id, state: severity });
      }
      if (i < layers.length - 1) await ctx.sleep(hopDelayMs);
    }

    ctx.log('done', {
      revertHint: 'Operator must manually restore health_state on affected services.',
    });
  },
};
