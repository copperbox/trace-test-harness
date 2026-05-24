import { createServicesRepo, createPushLogRepo } from '../db';
import type { ScenarioDef } from './types';

const STORM_MS = 60_000;

export const rateLimitStorm: ScenarioDef = {
  key: 'rate-limit-storm',
  name: 'Rate-Limit Storm',
  description:
    'Toggle force_rate_limit on one service for 60s, then back off. Tallies 429s seen in push_log.',
  params: [
    { key: 'serviceId', label: 'Service', kind: 'serviceId' },
    { key: 'durationMs', label: 'Duration (ms)', kind: 'number', default: STORM_MS },
  ],
  run: async (ctx) => {
    const id = String(ctx.params.serviceId ?? '');
    if (!id) throw new Error('serviceId is required');
    const durationMs = Number(ctx.params.durationMs ?? STORM_MS);
    const services = createServicesRepo(ctx.db);
    const pushLog = createPushLogRepo(ctx.db);

    const svc = services.get(id);
    if (!svc) throw new Error(`service not found: ${id}`);
    const startedAt = Date.now();
    const original = svc.toggles;

    services.update(id, { toggles: { ...original, force_rate_limit: true } });
    await ctx.emitterMgr.updateService(id);
    ctx.log('storm-on', { serviceId: id, durationMs });

    await ctx.sleep(durationMs);

    services.update(id, { toggles: { ...original, force_rate_limit: false } });
    await ctx.emitterMgr.updateService(id);
    ctx.log('storm-off', { serviceId: id });

    // Count 429s emitted by this service in the window.
    const tail = pushLog.listForService(id, 500);
    const rateLimited = tail.filter(
      (p) => p.emitted_at >= startedAt && p.status_code === 429,
    ).length;
    ctx.log('done', { rateLimitedPushes: rateLimited });
  },
};
