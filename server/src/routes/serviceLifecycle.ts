import { Router, type Router as ExpressRouter } from 'express';
import type { RouteContext } from './context';
import { burstBody } from './schemas';

export function createServiceLifecycleRouter(ctx: RouteContext): ExpressRouter {
  const router = Router({ mergeParams: true });

  router.post('/start', async (req, res, next) => {
    try {
      const id = (req.params as { id: string }).id;
      const svc = ctx.services.get(id);
      if (!svc) {
        res.status(404).json({ error: 'service not found' });
        return;
      }
      const mgr = await ctx.getEmitterManager();
      if (!mgr) {
        res.status(503).json({ error: 'emitter manager unavailable' });
        return;
      }
      await mgr.startService(id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/stop', async (req, res, next) => {
    try {
      const id = (req.params as { id: string }).id;
      const svc = ctx.services.get(id);
      if (!svc) {
        res.status(404).json({ error: 'service not found' });
        return;
      }
      const mgr = await ctx.getEmitterManager();
      if (!mgr) {
        res.status(503).json({ error: 'emitter manager unavailable' });
        return;
      }
      await mgr.stopService(id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/burst', async (req, res, next) => {
    try {
      const id = (req.params as { id: string }).id;
      const body = burstBody.parse(req.body);
      const svc = ctx.services.get(id);
      if (!svc) {
        res.status(404).json({ error: 'service not found' });
        return;
      }
      const mgr = await ctx.getEmitterManager();
      if (!mgr) {
        res.status(503).json({ error: 'emitter manager unavailable' });
        return;
      }
      const tickResult = await mgr.runBurst(id, {
        spanCount: body.spanCount,
        ...(body.overrideToggles ? { overrideToggles: body.overrideToggles } : {}),
      });
      res.json({ ok: true, tickResult });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
