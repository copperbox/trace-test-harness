import { Router, type Router as ExpressRouter } from 'express';
import type { RouteContext } from './context';
import { toDependencyRecord } from './mappers';
import { dependencyCreateBody } from './schemas';
import { wouldCreateCycle } from '../util/cycleDetect';

export function createDependenciesRouter(ctx: RouteContext): ExpressRouter {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(ctx.dependencies.list().map(toDependencyRecord));
  });

  router.post('/', (req, res, next) => {
    try {
      const body = dependencyCreateBody.parse(req.body);
      // from must reference an existing service
      const from = ctx.services.get(body.fromServiceId);
      if (!from) {
        res.status(400).json({ error: `fromServiceId not found: ${body.fromServiceId}` });
        return;
      }
      if (body.toServiceId) {
        const to = ctx.services.get(body.toServiceId);
        if (!to) {
          res.status(400).json({ error: `toServiceId not found: ${body.toServiceId}` });
          return;
        }
        // Cycle check on the existing edge set.
        const existing = ctx.dependencies.list().map((d) => ({
          fromServiceId: d.from_service_id,
          toServiceId: d.to_service_id,
        }));
        if (wouldCreateCycle(existing, body.fromServiceId, body.toServiceId)) {
          res.status(400).json({ error: 'edge would create a cycle' });
          return;
        }
      }
      const created = ctx.dependencies.create({
        from_service_id: body.fromServiceId,
        to_service_id: body.toServiceId ?? null,
        external_name: body.externalName ?? null,
        dep_type: body.depType,
      });
      res.status(201).json(toDependencyRecord(created));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', (req, res, next) => {
    try {
      const ok = ctx.dependencies.delete(req.params.id);
      if (!ok) {
        res.status(404).json({ error: 'dependency not found' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
