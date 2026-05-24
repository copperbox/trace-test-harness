import { createServicesRepo } from '../db';
import type { HealthState } from '../db/types';
import type { ScenarioDef } from './types';

export const flapStorm: ScenarioDef = {
  key: 'flap-storm',
  name: 'Flap Storm',
  description:
    'Toggle one service between ok and critical for N cycles. Exercises depsera flap protection.',
  params: [
    { key: 'serviceId', label: 'Service', kind: 'serviceId' },
    { key: 'cycles', label: 'Cycles', kind: 'number', default: 20 },
    { key: 'periodMs', label: 'Period (ms)', kind: 'number', default: 1000 },
  ],
  run: async (ctx) => {
    const id = String(ctx.params.serviceId ?? '');
    if (!id) throw new Error('serviceId is required');
    const cycles = Math.max(1, Number(ctx.params.cycles ?? 20));
    const periodMs = Math.max(1, Number(ctx.params.periodMs ?? 1000));
    const services = createServicesRepo(ctx.db);

    const svc = services.get(id);
    if (!svc) throw new Error(`service not found: ${id}`);
    const originalState = svc.toggles.health_state;

    ctx.log('start', { serviceId: id, cycles, periodMs, originalState });

    for (let i = 0; i < cycles; i++) {
      if (ctx.signal.aborted) return;
      const next: HealthState = i % 2 === 0 ? 'critical' : 'ok';
      const current = services.get(id);
      if (!current) {
        ctx.log('missing-service', { id });
        break;
      }
      services.update(id, { toggles: { ...current.toggles, health_state: next } });
      await ctx.emitterMgr.updateService(id);
      ctx.log('flip', { cycle: i, state: next });
      if (i < cycles - 1) await ctx.sleep(periodMs);
    }

    ctx.log('done');
  },
};
