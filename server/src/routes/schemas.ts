// Route-layer zod schemas (camelCase API surface).
// DB-layer schemas live in ../db/schemas.ts; these wrap or restate where needed.

import { z } from 'zod';
import {
  healthFormatSchema,
  depTypeSchema,
  toggleStateSchema,
} from '../db/schemas';

export const teamCreateBody = z.object({
  name: z.string().min(1),
  notes: z.string().nullable().optional(),
});

export const teamPatchBody = z
  .object({
    name: z.string().min(1),
    notes: z.string().nullable(),
  })
  .partial();

export const apiKeyPutBody = z.object({
  apiKey: z.string().min(1),
});

export const serviceCreateBody = z.object({
  teamId: z.string().min(1),
  name: z.string().min(1),
  healthFormat: healthFormatSchema.optional(),
  emitIntervalMs: z.number().int().min(1).optional(),
});

export const servicePatchBody = z
  .object({
    name: z.string().min(1),
    teamId: z.string().min(1),
    healthFormat: healthFormatSchema,
    emitIntervalMs: z.number().int().min(1),
  })
  .partial();

export const dependencyCreateBody = z
  .object({
    fromServiceId: z.string().min(1),
    toServiceId: z.string().min(1).nullable().optional(),
    externalName: z.string().min(1).nullable().optional(),
    depType: depTypeSchema,
  })
  .refine(
    (d) => Boolean(d.toServiceId) !== Boolean(d.externalName),
    {
      message: 'exactly one of toServiceId or externalName must be present',
    },
  );

export const togglePutBody = toggleStateSchema.partial();

export const burstBody = z.object({
  spanCount: z.number().int().min(1),
  overrideToggles: z.record(z.unknown()).optional(),
});

export const scenarioRunBody = z
  .object({
    params: z.record(z.unknown()).nullable().optional(),
  })
  .optional();
