import { Router } from 'express';
import { z } from 'zod';
import type { RouteContext } from './context';

const updateSchema = z.object({
  depseraBaseUrl: z
    .string()
    .trim()
    .min(1, 'depseraBaseUrl required')
    .url('depseraBaseUrl must be a valid URL')
    .refine((u) => /^https?:\/\//i.test(u), 'depseraBaseUrl must use http or https'),
});

export function createSettingsRouter(ctx: RouteContext) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(ctx.settings.get());
  });

  router.put('/', (req, res, next) => {
    try {
      const { depseraBaseUrl } = updateSchema.parse(req.body);
      const url = depseraBaseUrl.replace(/\/+$/, '');
      res.json(ctx.settings.setDepseraBaseUrl(url));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
