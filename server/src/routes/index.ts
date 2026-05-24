import type { Express, NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ZodError } from 'zod';
import {
  buildRouteContext,
  type RouteContext,
  type BuildContextOverrides,
} from './context';
import { createTeamsRouter } from './teams';
import { createServicesRouter } from './services';
import { createServiceTogglesRouter } from './serviceToggles';
import { createServiceLifecycleRouter } from './serviceLifecycle';
import { createDependenciesRouter } from './dependencies';
import { createPresetsRouter } from './presets';
import { createActivityRouter } from './activity';
import { createScenariosRouter } from './scenarios';
import { createSettingsRouter } from './settings';

export { buildRouteContext } from './context';
export type { RouteContext, BuildContextOverrides } from './context';

export interface RegisterRoutesOptions extends BuildContextOverrides {
  ctx?: RouteContext;
}

export function registerRoutes(
  app: Express,
  db: Database.Database,
  opts: RegisterRoutesOptions = {},
): RouteContext {
  const ctx = opts.ctx ?? buildRouteContext(db, opts);

  app.get('/api/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api/teams', createTeamsRouter(ctx));

  // Services + nested toggles + lifecycle. Mount the nested routers on the
  // shared services router so the path looks like /api/services/:id/{toggles,start,...}
  const servicesRouter = Router();
  servicesRouter.use('/', createServicesRouter(ctx));
  servicesRouter.use('/:id/toggles', createServiceTogglesRouter(ctx));
  servicesRouter.use('/:id', createServiceLifecycleRouter(ctx));
  app.use('/api/services', servicesRouter);

  app.use('/api/dependencies', createDependenciesRouter(ctx));
  app.use('/api/presets', createPresetsRouter(ctx));
  app.use('/api/activity', createActivityRouter(ctx));
  app.use('/api/scenarios', createScenariosRouter(ctx));
  app.use('/api/settings', createSettingsRouter(ctx));

  // Central error handler. Must be installed after all routers.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: err.errors.map((e) => e.message).join('; ') });
      return;
    }
    const msg = err instanceof Error ? err.message : 'internal error';
    // Never log raw bodies — they can contain API keys. Just the message.
    console.error('[api] error:', msg);
    res.status(500).json({ error: msg });
  });

  return ctx;
}
