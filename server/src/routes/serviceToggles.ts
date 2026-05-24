import { Router, type Router as ExpressRouter } from 'express';
import type { RouteContext } from './context';
import { togglePutBody } from './schemas';
import type { ToggleState } from '../db/types';

export function createServiceTogglesRouter(ctx: RouteContext): ExpressRouter {
  // mergeParams so we see :id from the parent mount point.
  const router = Router({ mergeParams: true });

  router.get('/', (req, res, next) => {
    try {
      const svc = ctx.services.get((req.params as { id: string }).id);
      if (!svc) {
        res.status(404).json({ error: 'service not found' });
        return;
      }
      res.json(svc.toggles);
    } catch (err) {
      next(err);
    }
  });

  router.put('/', async (req, res, next) => {
    try {
      const patch = togglePutBody.parse(req.body);
      const id = (req.params as { id: string }).id;
      const svc = ctx.services.get(id);
      if (!svc) {
        res.status(404).json({ error: 'service not found' });
        return;
      }
      // Shallow merge: top-level keys in `patch` overwrite top-level keys in
      // existing toggles. Objects like `span_kinds` are replaced wholesale to
      // avoid partial-mismatch states.
      const next: ToggleState = { ...svc.toggles, ...(patch as Partial<ToggleState>) };
      const updated = ctx.services.update(id, { toggles: next });
      if (!updated) {
        res.status(404).json({ error: 'service not found' });
        return;
      }
      // If running, ping emitter manager (best-effort).
      if (updated.is_running) {
        const mgr = await ctx.getEmitterManager();
        if (mgr) {
          try {
            await mgr.updateService(id);
          } catch {
            // ignore — emitter problems shouldn't block toggle updates
          }
        }
      }
      res.json(updated.toggles);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
