import { Router, type Router as ExpressRouter } from 'express';
import type { RouteContext } from './context';
import { listPresets, applyPresetToDb } from '../db';

export function createPresetsRouter(ctx: RouteContext): ExpressRouter {
  const router = Router();

  router.get('/', (_req, res, next) => {
    try {
      res.json(listPresets());
    } catch (err) {
      next(err);
    }
  });

  router.post('/:key/load', async (req, res, next) => {
    try {
      // Apply preset (DESTRUCTIVE — wipes existing rows). After this, every
      // service is_running = 0 by definition. If an emitter manager is wired,
      // stop everything it knows about so its in-memory state doesn't drift.
      const mgr = await ctx.getEmitterManager();
      if (mgr) {
        const before = ctx.services.list();
        for (const s of before) {
          try {
            await mgr.stopService(s.id);
          } catch {
            // ignore
          }
        }
      }
      applyPresetToDb(ctx.db, req.params.key);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
