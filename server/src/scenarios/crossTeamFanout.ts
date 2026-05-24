import { createServicesRepo, createDependenciesRepo } from '../db';
import type { ScenarioDef } from './types';

export const crossTeamFanout: ScenarioDef = {
  key: 'cross-team-fanout',
  name: 'Cross-Team Fanout',
  description:
    'From a root service, run bursts targeting each downstream owned by a different team. Exercises cross-team auto-association.',
  params: [
    { key: 'rootServiceId', label: 'Root service', kind: 'serviceId' },
    { key: 'burstSize', label: 'Burst size', kind: 'number', default: 20 },
  ],
  run: async (ctx) => {
    const root = String(ctx.params.rootServiceId ?? '');
    if (!root) throw new Error('rootServiceId is required');
    const burstSize = Math.max(1, Number(ctx.params.burstSize ?? 20));
    const services = createServicesRepo(ctx.db);
    const deps = createDependenciesRepo(ctx.db);

    const rootSvc = services.get(root);
    if (!rootSvc) throw new Error(`root service not found: ${root}`);
    const outgoing = deps.list({ fromServiceId: root });

    const crossTeam: Array<{ depId: string; targetId: string; targetName: string }> = [];
    for (const d of outgoing) {
      if (!d.to_service_id) continue;
      const target = services.get(d.to_service_id);
      if (!target) continue;
      if (target.team_id === rootSvc.team_id) continue;
      crossTeam.push({ depId: d.id, targetId: target.id, targetName: target.name });
    }

    ctx.log('start', { root, crossTeamCount: crossTeam.length });

    const originalToggles = rootSvc.toggles;
    for (const t of crossTeam) {
      if (ctx.signal.aborted) return;
      // Spoof dep_name_for_match so the burst's spans target this downstream by name.
      services.update(root, {
        toggles: { ...originalToggles, dep_name_for_match: t.targetName },
      });
      await ctx.emitterMgr.updateService(root);
      await ctx.emitterMgr.runBurst(root, { spanCount: burstSize });
      ctx.log('fanout-burst', {
        targetId: t.targetId,
        targetName: t.targetName,
        spanCount: burstSize,
      });
    }

    services.update(root, { toggles: originalToggles });
    await ctx.emitterMgr.updateService(root);
    ctx.log('done');
  },
};
