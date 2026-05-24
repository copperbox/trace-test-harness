import { Router, type Router as ExpressRouter } from 'express';
import type { RouteContext } from './context';
import { toTeamRecord } from './mappers';
import { teamCreateBody, teamPatchBody, apiKeyPutBody } from './schemas';

export function createTeamsRouter(ctx: RouteContext): ExpressRouter {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(ctx.teams.list().map(toTeamRecord));
  });

  router.post('/', (req, res, next) => {
    try {
      const body = teamCreateBody.parse(req.body);
      const team = ctx.teams.create({
        name: body.name,
        notes: body.notes ?? null,
      });
      res.status(201).json(toTeamRecord(team));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req, res, next) => {
    try {
      const body = teamPatchBody.parse(req.body);
      const existing = ctx.teams.get(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'team not found' });
        return;
      }
      const updated = ctx.teams.update(req.params.id, body);
      res.json(toTeamRecord(updated!));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', (req, res, next) => {
    try {
      const ok = ctx.teams.delete(req.params.id);
      if (!ok) {
        res.status(404).json({ error: 'team not found' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id/api-key', (req, res, next) => {
    try {
      const body = apiKeyPutBody.parse(req.body);
      const existing = ctx.teams.get(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'team not found' });
        return;
      }
      const updated = ctx.teams.setApiKey(req.params.id, body.apiKey);
      res.json(toTeamRecord(updated!));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id/api-key', (req, res, next) => {
    try {
      const existing = ctx.teams.get(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'team not found' });
        return;
      }
      const updated = ctx.teams.setApiKey(req.params.id, null);
      res.json(toTeamRecord(updated!));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
