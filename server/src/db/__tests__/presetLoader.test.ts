import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { ZodError } from 'zod';
import { runMigrations } from '../migrations';
import {
  listPresets,
  loadPreset,
  applyPresetToDb,
  presetJsonSchema,
} from '../presetLoader';

function fresh(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  return db;
}

describe('listPresets', () => {
  it('returns the three canned presets by filename key', () => {
    const presets = listPresets();
    const keys = presets.map((p) => p.key).sort();
    expect(keys).toEqual(['cross-team-fanout', 'single-service', 'three-team-ecommerce']);
    for (const p of presets) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.description?.length).toBeGreaterThan(0);
    }
  });
});

describe('loadPreset', () => {
  it('parses three-team-ecommerce and passes zod validation', () => {
    const preset = loadPreset('three-team-ecommerce');
    expect(preset.name).toBe('three-team-ecommerce');
    expect(preset.teams.length).toBe(3);
    expect(preset.services.length).toBeGreaterThanOrEqual(5);
    // Re-parse to confirm schema acceptance.
    expect(() => presetJsonSchema.parse(preset)).not.toThrow();
  });

  it('throws on nonexistent key', () => {
    expect(() => loadPreset('nonexistent')).toThrow(/not found/i);
  });

  it('rejects a preset with both `to` and `external_name`', () => {
    expect(() =>
      presetJsonSchema.parse({
        name: 'bad',
        teams: [{ id: 't1', name: 't1' }],
        services: [
          { id: 's1', team_id: 't1', name: 's1' },
          { id: 's2', team_id: 't1', name: 's2' },
        ],
        dependencies: [
          { from: 's1', to: 's2', external_name: 'stripe', dep_type: 'rest' },
        ],
      }),
    ).toThrow(ZodError);
  });
});

describe('applyPresetToDb', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = fresh();
  });

  it('applies single-service: 1 team, 1 service, 0 deps, IDs preserved', () => {
    const result = applyPresetToDb(db, 'single-service');
    expect(result).toEqual({ teams: 1, services: 1, dependencies: 0 });

    const teams = db.prepare('SELECT id, name FROM teams').all() as Array<{ id: string; name: string }>;
    expect(teams).toEqual([{ id: 't-solo', name: 'solo-team' }]);

    const services = db
      .prepare('SELECT id, team_id, name, health_format FROM services')
      .all() as Array<{ id: string; team_id: string; name: string; health_format: string }>;
    expect(services).toEqual([
      { id: 's-solo-app', team_id: 't-solo', name: 'solo-app', health_format: 'default' },
    ]);

    const deps = db.prepare('SELECT COUNT(*) AS n FROM dependencies').get() as { n: number };
    expect(deps.n).toBe(0);
  });

  it('applies three-team-ecommerce with right counts and at least one external dep', () => {
    const result = applyPresetToDb(db, 'three-team-ecommerce');
    expect(result.teams).toBe(3);
    expect(result.services).toBeGreaterThanOrEqual(5);
    expect(result.dependencies).toBeGreaterThanOrEqual(5);

    const external = db
      .prepare(
        'SELECT COUNT(*) AS n FROM dependencies WHERE external_name IS NOT NULL AND to_service_id IS NULL',
      )
      .get() as { n: number };
    expect(external.n).toBeGreaterThanOrEqual(1);

    const depTypes = db.prepare('SELECT DISTINCT dep_type FROM dependencies').all() as Array<{
      dep_type: string;
    }>;
    expect(depTypes.length).toBeGreaterThanOrEqual(2);
  });

  it('applies cross-team-fanout with shared infra service used by multiple upstreams', () => {
    const result = applyPresetToDb(db, 'cross-team-fanout');
    expect(result.teams).toBe(4);

    const incomingToPostgres = db
      .prepare('SELECT COUNT(*) AS n FROM dependencies WHERE to_service_id = ?')
      .get('s-postgres') as { n: number };
    expect(incomingToPostgres.n).toBeGreaterThanOrEqual(2);
  });

  it('wipes prior preset data when applying a second preset', () => {
    applyPresetToDb(db, 'three-team-ecommerce');
    const firstTeamId = (db.prepare('SELECT id FROM teams WHERE id = ?').get('t-edge') as
      | { id: string }
      | undefined)?.id;
    expect(firstTeamId).toBe('t-edge');

    applyPresetToDb(db, 'single-service');
    const gone = db.prepare('SELECT id FROM teams WHERE id = ?').get('t-edge');
    expect(gone).toBeUndefined();
    const solo = db.prepare('SELECT id FROM teams WHERE id = ?').get('t-solo');
    expect(solo).toBeDefined();

    const counts = db.prepare(
      'SELECT (SELECT COUNT(*) FROM teams) AS t, (SELECT COUNT(*) FROM services) AS s, (SELECT COUNT(*) FROM dependencies) AS d',
    ).get() as { t: number; s: number; d: number };
    expect(counts).toEqual({ t: 1, s: 1, d: 0 });
  });

  it('stores parseable default toggles for inserted services', () => {
    applyPresetToDb(db, 'single-service');
    const row = db.prepare('SELECT toggles_json FROM services WHERE id = ?').get('s-solo-app') as
      | { toggles_json: string }
      | undefined;
    expect(row).toBeDefined();
    const toggles = JSON.parse(row!.toggles_json);
    expect(toggles.health_state).toBe('ok');
    expect(toggles.latency_profile).toBe('baseline');
    expect(toggles.error_rate_pct).toBe(0);
    expect(toggles.span_kinds).toBeDefined();
  });
});
