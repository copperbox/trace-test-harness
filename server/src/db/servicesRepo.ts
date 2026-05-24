import type Database from 'better-sqlite3';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { Service, SchemaConfig, ToggleState, HealthFormat } from './types';
import { serviceCreateSchema, serviceUpdateSchema } from './schemas';

type ServiceRow = {
  id: string;
  team_id: string;
  name: string;
  http_port: number | null;
  health_format: string;
  schema_config_json: string | null;
  is_running: number;
  emit_interval_ms: number;
  toggles_json: string;
};

function rowToService(row: ServiceRow): Service {
  return {
    id: row.id,
    team_id: row.team_id,
    name: row.name,
    http_port: row.http_port,
    health_format: row.health_format as HealthFormat,
    schema_config: row.schema_config_json
      ? (JSON.parse(row.schema_config_json) as SchemaConfig)
      : null,
    is_running: row.is_running === 1,
    emit_interval_ms: row.emit_interval_ms,
    toggles: JSON.parse(row.toggles_json) as ToggleState,
  };
}

export function createServicesRepo(db: Database.Database) {
  const insert = db.prepare(
    `INSERT INTO services
      (id, team_id, name, http_port, health_format, schema_config_json, is_running, emit_interval_ms, toggles_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const selectById = db.prepare('SELECT * FROM services WHERE id = ?');
  const selectAll = db.prepare('SELECT * FROM services ORDER BY name');
  const selectByTeam = db.prepare('SELECT * FROM services WHERE team_id = ? ORDER BY name');
  const deleteById = db.prepare('DELETE FROM services WHERE id = ?');
  const updateRunning = db.prepare('UPDATE services SET is_running = ? WHERE id = ?');

  return {
    create(input: z.infer<typeof serviceCreateSchema>): Service {
      const data = serviceCreateSchema.parse(input);
      const id = nanoid(12);
      insert.run(
        id,
        data.team_id,
        data.name,
        data.http_port ?? null,
        data.health_format,
        data.schema_config ? JSON.stringify(data.schema_config) : null,
        data.is_running ? 1 : 0,
        data.emit_interval_ms ?? 5000,
        JSON.stringify(data.toggles),
      );
      const row = selectById.get(id) as ServiceRow;
      return rowToService(row);
    },

    get(id: string): Service | null {
      const row = selectById.get(id) as ServiceRow | undefined;
      return row ? rowToService(row) : null;
    },

    list(opts: { teamId?: string } = {}): Service[] {
      const rows = (opts.teamId
        ? (selectByTeam.all(opts.teamId) as ServiceRow[])
        : (selectAll.all() as ServiceRow[]));
      return rows.map(rowToService);
    },

    update(id: string, patch: z.infer<typeof serviceUpdateSchema>): Service | null {
      const data = serviceUpdateSchema.parse(patch);
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [k, v] of Object.entries(data)) {
        if (v === undefined) continue;
        if (k === 'schema_config') {
          fields.push('schema_config_json = ?');
          values.push(v === null ? null : JSON.stringify(v));
        } else if (k === 'toggles') {
          fields.push('toggles_json = ?');
          values.push(JSON.stringify(v));
        } else if (k === 'is_running') {
          fields.push('is_running = ?');
          values.push(v ? 1 : 0);
        } else {
          fields.push(`${k} = ?`);
          values.push(v);
        }
      }
      if (fields.length === 0) return this.get(id);
      values.push(id);
      db.prepare(`UPDATE services SET ${fields.join(', ')} WHERE id = ?`).run(...values);
      return this.get(id);
    },

    delete(id: string): boolean {
      const res = deleteById.run(id);
      return res.changes > 0;
    },

    setRunning(id: string, running: boolean): Service | null {
      updateRunning.run(running ? 1 : 0, id);
      return this.get(id);
    },
  };
}

export type ServicesRepo = ReturnType<typeof createServicesRepo>;
