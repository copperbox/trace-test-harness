import { Router, type Router as ExpressRouter } from 'express';
import type { RouteContext } from './context';
import { toPushLogRecord } from './mappers';

function parseLimit(raw: unknown, fallback: number): number {
  if (typeof raw !== 'string') return fallback;
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n) || n <= 0) return fallback;
  return Math.min(n, 1000);
}

export function createActivityRouter(ctx: RouteContext): ExpressRouter {
  const router = Router();

  router.get('/', (req, res, next) => {
    try {
      const limit = parseLimit(req.query.limit, 100);
      res.json(ctx.pushLog.tail(limit).map(toPushLogRecord));
    } catch (err) {
      next(err);
    }
  });

  router.get('/by-service/:id', (req, res, next) => {
    try {
      const limit = parseLimit(req.query.limit, 100);
      res.json(ctx.pushLog.listForService(req.params.id, limit).map(toPushLogRecord));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
