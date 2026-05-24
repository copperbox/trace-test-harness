import { createServicesRepo } from '../db';
import type { ScenarioDef } from './types';

export const schemaMismatch: ScenarioDef = {
  key: 'schema-mismatch',
  name: 'Schema Mismatch',
  description:
    'Set custom_metric_names that do not match the service schema_config, fire a burst, then restore.',
  params: [
    { key: 'serviceId', label: 'Service', kind: 'serviceId' },
    { key: 'burstSize', label: 'Burst size', kind: 'number', default: 15 },
  ],
  run: async (ctx) => {
    const id = String(ctx.params.serviceId ?? '');
    if (!id) throw new Error('serviceId is required');
    const burstSize = Math.max(1, Number(ctx.params.burstSize ?? 15));
    const services = createServicesRepo(ctx.db);
    const svc = services.get(id);
    if (!svc) throw new Error(`service not found: ${id}`);

    const original = svc.toggles;
    const schemaMapping = svc.schema_config?.metric_mappings ?? {};
    // Choose names that intentionally don't match anything declared.
    const bogus: Record<string, string> = {
      'dependency.health.status': `bogus.status.${Date.now()}`,
      'dependency.health.healthy': `bogus.healthy.${Date.now()}`,
      'dependency.health.latency': `bogus.latency.${Date.now()}`,
    };

    services.update(id, { toggles: { ...original, custom_metric_names: bogus } });
    await ctx.emitterMgr.updateService(id);
    ctx.log('mismatch-on', { serviceId: id, schemaMapping, bogus });

    await ctx.emitterMgr.runBurst(id, { spanCount: burstSize });
    ctx.log('burst', { serviceId: id, spanCount: burstSize });

    services.update(id, { toggles: original });
    await ctx.emitterMgr.updateService(id);
    ctx.log('done');
  },
};
