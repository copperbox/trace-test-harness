import { createServicesRepo } from '../db';
import type { ScenarioDef } from './types';

export const partialPushDrift: ScenarioDef = {
  key: 'partial-push-drift',
  name: 'Partial Push Drift',
  description:
    'Send a few full pushes, flip partial_push: true, then continue. Exercises DPS-104.',
  params: [
    { key: 'serviceId', label: 'Service', kind: 'serviceId' },
    { key: 'fullBursts', label: 'Full bursts', kind: 'number', default: 3 },
    { key: 'partialBursts', label: 'Partial bursts', kind: 'number', default: 3 },
    { key: 'gapMs', label: 'Gap (ms)', kind: 'number', default: 500 },
  ],
  run: async (ctx) => {
    const id = String(ctx.params.serviceId ?? '');
    if (!id) throw new Error('serviceId is required');
    const fullBursts = Math.max(1, Number(ctx.params.fullBursts ?? 3));
    const partialBursts = Math.max(1, Number(ctx.params.partialBursts ?? 3));
    const gapMs = Math.max(0, Number(ctx.params.gapMs ?? 500));
    const services = createServicesRepo(ctx.db);
    const svc = services.get(id);
    if (!svc) throw new Error(`service not found: ${id}`);
    const original = svc.toggles;

    services.update(id, { toggles: { ...original, partial_push: false } });
    await ctx.emitterMgr.updateService(id);
    ctx.log('phase-full', { count: fullBursts });
    for (let i = 0; i < fullBursts; i++) {
      if (ctx.signal.aborted) return;
      await ctx.emitterMgr.runBurst(id, { spanCount: 10 });
      ctx.log('full-burst', { i, at: Date.now() });
      if (i < fullBursts - 1) await ctx.sleep(gapMs);
    }

    services.update(id, { toggles: { ...original, partial_push: true } });
    await ctx.emitterMgr.updateService(id);
    ctx.log('phase-partial', { count: partialBursts });
    for (let i = 0; i < partialBursts; i++) {
      if (ctx.signal.aborted) return;
      await ctx.emitterMgr.runBurst(id, { spanCount: 10 });
      ctx.log('partial-burst', { i, at: Date.now() });
      if (i < partialBursts - 1) await ctx.sleep(gapMs);
    }

    services.update(id, { toggles: original });
    await ctx.emitterMgr.updateService(id);
    ctx.log('done');
  },
};
