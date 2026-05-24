import { createServicesRepo } from '../db';
import type { ScenarioDef } from './types';

export const autoDiscoverBurst: ScenarioDef = {
  key: 'auto-discover-burst',
  name: 'Auto-Discover Burst',
  description:
    'Pick N services. Temporarily flip unknown_service_name + new_external_dep, fire a burst, then restore.',
  params: [
    { key: 'n', label: 'Service count', kind: 'number', default: 5 },
    { key: 'peerSuffix', label: 'Peer suffix', kind: 'string', default: '' },
  ],
  run: async (ctx) => {
    const n = Math.max(1, Number(ctx.params.n ?? 5));
    const suffix = String(ctx.params.peerSuffix ?? `${Math.random().toString(36).slice(2, 8)}`);
    const services = createServicesRepo(ctx.db);
    const all = services.list();
    const picked = all.slice(0, n);

    ctx.log('start', { n: picked.length, suffix });

    for (const svc of picked) {
      if (ctx.signal.aborted) return;
      const original = svc.toggles;
      const burstToggles = {
        ...original,
        unknown_service_name: true,
        new_external_dep: true,
      };
      services.update(svc.id, { toggles: burstToggles });
      await ctx.emitterMgr.updateService(svc.id);
      ctx.log('flip-on', { serviceId: svc.id, suffix });

      await ctx.emitterMgr.runBurst(svc.id, { spanCount: 25 });
      ctx.log('burst', { serviceId: svc.id, spanCount: 25 });

      services.update(svc.id, { toggles: original });
      await ctx.emitterMgr.updateService(svc.id);
      ctx.log('flip-off', { serviceId: svc.id });
    }

    ctx.log('done');
  },
};
