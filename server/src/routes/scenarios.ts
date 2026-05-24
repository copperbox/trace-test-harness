import { Router, type Router as ExpressRouter } from 'express';
import type { RouteContext } from './context';
import { toScenarioRunRecord } from './mappers';
import { scenarioRunBody } from './schemas';

function parseLimit(raw: unknown, fallback: number): number {
  if (typeof raw !== 'string') return fallback;
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n) || n <= 0) return fallback;
  return Math.min(n, 500);
}

export function createScenariosRouter(ctx: RouteContext): ExpressRouter {
  const router = Router();

  // GET /api/scenarios — list registered scenarios. If Workstream H hasn't
  // shipped a registry, return [] (the UI just won't show entries).
  // TODO: when Workstream H is merged, this picks up its registry automatically.
  router.get('/', async (_req, res, next) => {
    try {
      const reg = await ctx.getScenarioRegistry();
      if (!reg) {
        res.json([]);
        return;
      }
      res.json(reg.list());
    } catch (err) {
      next(err);
    }
  });

  // GET /api/scenarios/runs — recent runs.
  router.get('/runs', (req, res, next) => {
    try {
      const limit = parseLimit(req.query.limit, 50);
      res.json(ctx.scenarioRuns.list({ limit }).map(toScenarioRunRecord));
    } catch (err) {
      next(err);
    }
  });

  router.get('/runs/:id', (req, res, next) => {
    try {
      const run = ctx.scenarioRuns.get(req.params.id);
      if (!run) {
        res.status(404).json({ error: 'run not found' });
        return;
      }
      res.json(toScenarioRunRecord(run));
    } catch (err) {
      next(err);
    }
  });

  router.post('/runs/:id/abort', async (req, res, next) => {
    try {
      const existing = ctx.scenarioRuns.get(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'run not found' });
        return;
      }
      const reg = await ctx.getScenarioRegistry();
      if (reg) {
        try {
          await reg.abort(req.params.id);
        } catch {
          // fall through — still mark aborted in DB so user sees consistent state
        }
      }
      if (existing.status === 'running') {
        ctx.scenarioRuns.markEnded(existing.id, 'aborted', existing.log);
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:key/run', async (req, res, next) => {
    try {
      const parsed = scenarioRunBody.parse(req.body ?? {});
      const params = parsed?.params ?? null;
      const reg = await ctx.getScenarioRegistry();
      if (!reg) {
        res.status(404).json({ error: `scenario not found: ${req.params.key}` });
        return;
      }
      const known = reg.list().some((s) => s.key === req.params.key);
      if (!known) {
        res.status(404).json({ error: `scenario not found: ${req.params.key}` });
        return;
      }
      const result = await reg.run(req.params.key, params);
      res.status(202).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
