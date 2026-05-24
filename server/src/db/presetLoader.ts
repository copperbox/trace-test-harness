// Reads canned topology JSON files from server/presets/ and applies them to the harness DB.
//
// DESTRUCTIVE: applyPreset() wipes all rows from dependencies, services, and teams
// (in that order to respect FK) before inserting the preset's contents. Callers (the
// REST API in Workstream I) must gate this behind explicit user confirmation.
//
// Preset IDs are preserved verbatim — the loader inserts teams/services/dependencies
// using the IDs declared in the JSON file, overriding the repos' nanoid auto-gen.

import fs from 'node:fs';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type Database from 'better-sqlite3';
import { getDb } from './connection';
import {
  healthFormatSchema,
  depTypeSchema,
} from './schemas';
import type { ToggleState } from './types';

// ---- Preset shape (matches §3.5 of docs/PLAN.md — no tier/layer/rank/depth) ----

const presetTeamSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  notes: z.string().optional(),
});

const presetServiceSchema = z.object({
  id: z.string().min(1),
  team_id: z.string().min(1),
  name: z.string().min(1),
  health_format: healthFormatSchema.optional(),
  emit_interval_ms: z.number().int().min(1).optional(),
});

const presetDependencySchema = z
  .object({
    id: z.string().min(1).optional(),
    from: z.string().min(1),
    to: z.string().min(1).optional(),
    external_name: z.string().min(1).optional(),
    dep_type: depTypeSchema,
  })
  .refine((d) => Boolean(d.to) !== Boolean(d.external_name), {
    message: '`to` and `external_name` are mutually exclusive (exactly one required)',
  });

export const presetJsonSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  teams: z.array(presetTeamSchema).min(1),
  services: z.array(presetServiceSchema).min(1),
  dependencies: z.array(presetDependencySchema),
});

export type PresetJson = z.infer<typeof presetJsonSchema>;

// ---- Path resolution ----

function presetsDir(): string {
  // Walk up from this file looking for a sibling `presets/` directory.
  // Handles both tsx (src/db) and compiled (dist/db) layouts.
  const candidates = [
    path.resolve(__dirname, '../../presets'),
    path.resolve(__dirname, '../../../presets'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0];
}

// ---- Default ToggleState used when a preset doesn't override it ----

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

// ---- Public API ----

export function listPresets(): Array<{ key: string; name: string; description?: string }> {
  const dir = presetsDir();
  if (!fs.existsSync(dir)) return [];
  const entries = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const out: Array<{ key: string; name: string; description?: string }> = [];
  for (const file of entries) {
    const key = file.replace(/\.json$/, '');
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    const parsed = presetJsonSchema.parse(JSON.parse(raw));
    out.push({
      key,
      name: parsed.name,
      ...(parsed.description ? { description: parsed.description } : {}),
    });
  }
  return out;
}

export function loadPreset(key: string): PresetJson {
  const dir = presetsDir();
  const file = path.join(dir, `${key}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(`Preset not found: ${key}`);
  }
  const raw = fs.readFileSync(file, 'utf8');
  return presetJsonSchema.parse(JSON.parse(raw));
}

export interface ApplyPresetResult {
  teams: number;
  services: number;
  dependencies: number;
}

export function applyPreset(key: string, db?: Database.Database): ApplyPresetResult {
  const target = db ?? getDb();
  return applyPresetToDb(target, key);
}

export function applyPresetToDb(db: Database.Database, key: string): ApplyPresetResult {
  const preset = loadPreset(key);

  const deleteDeps = db.prepare('DELETE FROM dependencies');
  const deleteServices = db.prepare('DELETE FROM services');
  const deleteTeams = db.prepare('DELETE FROM teams');

  const insertTeam = db.prepare(
    'INSERT INTO teams (id, name, depsera_api_key, notes) VALUES (?, ?, NULL, ?)',
  );
  const insertService = db.prepare(
    `INSERT INTO services
      (id, team_id, name, http_port, health_format, schema_config_json, is_running, emit_interval_ms, toggles_json)
     VALUES (?, ?, ?, NULL, ?, NULL, 0, ?, ?)`,
  );
  const insertDep = db.prepare(
    `INSERT INTO dependencies
      (id, from_service_id, to_service_id, external_name, dep_type, attrs_json)
     VALUES (?, ?, ?, ?, ?, NULL)`,
  );

  const tx = db.transaction(() => {
    deleteDeps.run();
    deleteServices.run();
    deleteTeams.run();

    for (const t of preset.teams) {
      insertTeam.run(t.id, t.name, t.notes ?? null);
    }
    for (const s of preset.services) {
      insertService.run(
        s.id,
        s.team_id,
        s.name,
        s.health_format ?? 'default',
        s.emit_interval_ms ?? 5000,
        JSON.stringify(DEFAULT_TOGGLES),
      );
    }
    for (const d of preset.dependencies) {
      insertDep.run(
        d.id ?? nanoid(12),
        d.from,
        d.to ?? null,
        d.external_name ?? null,
        d.dep_type,
      );
    }
  });
  tx();

  return {
    teams: preset.teams.length,
    services: preset.services.length,
    dependencies: preset.dependencies.length,
  };
}
