import { Router, type Router as ExpressRouter } from 'express';
import type { RouteContext } from './context';
import { toServiceRecord } from './mappers';
import { serviceCreateBody, servicePatchBody } from './schemas';
import type { ToggleState } from '../db/types';

// Sensible default ToggleState for newly-created services. Mirrors
// DEFAULT_TOGGLES in presetLoader.ts.
const DEFAULT_TOGGLES: ToggleState = {
  health_state: 'ok',
  circuit_breaker_force_open: false,
  skipped_deps: [],
  latency_profile: 'baseline',
  latency_unit: 'ms',
  histogram_enabled: false,
  error_rate_pct: 0,
  error_5xx_pct: 0,
  error_4xx_pct: 0,
  span_kinds: { SERVER: 0.5, CLIENT: 0.5, PRODUCER: 0, CONSUMER: 0, INTERNAL: 0 },
  attribute_groups: ['http'],
  structured_attrs: false,
  unknown_service_name: false,
  new_external_dep: false,
  dep_name_for_match: null,
  custom_metric_names: {},
  partial_push: false,
  spans_per_emit: 5,
  force_rate_limit: false,
};

export function createServicesRouter(ctx: RouteContext): ExpressRouter {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(ctx.services.list().map(toServiceRecord));
  });

  router.post('/start-all', async (_req, res, next) => {
    try {
      const mgr = await ctx.getEmitterManager();
      if (!mgr) {
        res.status(503).json({ error: 'emitter manager unavailable' });
        return;
      }
      const started: string[] = [];
      const skipped: string[] = [];
      const errors: Array<{ id: string; message: string }> = [];
      for (const svc of ctx.services.list()) {
        if (svc.is_running) {
          skipped.push(svc.id);
          continue;
        }
        try {
          await mgr.startService(svc.id);
          started.push(svc.id);
        } catch (err) {
          errors.push({ id: svc.id, message: err instanceof Error ? err.message : 'failed' });
        }
      }
      res.json({ started, skipped, errors });
    } catch (err) {
      next(err);
    }
  });

  router.post('/stop-all', async (_req, res, next) => {
    try {
      const mgr = await ctx.getEmitterManager();
      if (!mgr) {
        res.status(503).json({ error: 'emitter manager unavailable' });
        return;
      }
      const stopped: string[] = [];
      const skipped: string[] = [];
      const errors: Array<{ id: string; message: string }> = [];
      for (const svc of ctx.services.list()) {
        if (!svc.is_running) {
          skipped.push(svc.id);
          continue;
        }
        try {
          await mgr.stopService(svc.id);
          stopped.push(svc.id);
        } catch (err) {
          errors.push({ id: svc.id, message: err instanceof Error ? err.message : 'failed' });
        }
      }
      res.json({ stopped, skipped, errors });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', (req, res, next) => {
    try {
      const body = serviceCreateBody.parse(req.body);
      // FK enforcement: team must exist.
      const team = ctx.teams.get(body.teamId);
      if (!team) {
        res.status(400).json({ error: `team not found: ${body.teamId}` });
        return;
      }
      const healthFormat = body.healthFormat ?? 'default';
      const httpPort =
        healthFormat === 'otlp_only' ? null : ctx.hostRegistry.allocatePort();

      const created = ctx.services.create({
        team_id: body.teamId,
        name: body.name,
        health_format: healthFormat,
        http_port: httpPort,
        emit_interval_ms: body.emitIntervalMs ?? 5000,
        toggles: DEFAULT_TOGGLES,
      });
      res.status(201).json(toServiceRecord(created));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', (req, res, next) => {
    try {
      const svc = ctx.services.get(req.params.id);
      if (!svc) {
        res.status(404).json({ error: 'service not found' });
        return;
      }
      res.json(toServiceRecord(svc));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req, res, next) => {
    try {
      const body = servicePatchBody.parse(req.body);
      const existing = ctx.services.get(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'service not found' });
        return;
      }
      if (body.teamId !== undefined) {
        const team = ctx.teams.get(body.teamId);
        if (!team) {
          res.status(400).json({ error: `team not found: ${body.teamId}` });
          return;
        }
      }
      const patch: Record<string, unknown> = {};
      if (body.name !== undefined) patch.name = body.name;
      if (body.teamId !== undefined) patch.team_id = body.teamId;
      if (body.healthFormat !== undefined) patch.health_format = body.healthFormat;
      if (body.emitIntervalMs !== undefined) patch.emit_interval_ms = body.emitIntervalMs;
      const updated = ctx.services.update(req.params.id, patch);
      res.json(toServiceRecord(updated!));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', (req, res, next) => {
    try {
      const existing = ctx.services.get(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'service not found' });
        return;
      }
      // Reject if any dependency references this service.
      const refs = ctx.dependencies.list({ fromServiceId: existing.id });
      const inbound = ctx.dependencies.list({ toServiceId: existing.id });
      if (refs.length > 0 || inbound.length > 0) {
        res
          .status(400)
          .json({ error: 'cannot delete service with dependencies; remove edges first' });
        return;
      }
      ctx.services.delete(existing.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
