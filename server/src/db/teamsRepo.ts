import type Database from 'better-sqlite3';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { Team } from './types';
import { teamCreateSchema, teamUpdateSchema } from './schemas';

type TeamRow = {
  id: string;
  name: string;
  depsera_api_key: string | null;
  notes: string | null;
};

function rowToTeam(row: TeamRow): Team {
  return {
    id: row.id,
    name: row.name,
    depsera_api_key: row.depsera_api_key,
    notes: row.notes,
  };
}

export function createTeamsRepo(db: Database.Database) {
  const insert = db.prepare(
    'INSERT INTO teams (id, name, depsera_api_key, notes) VALUES (?, ?, ?, ?)',
  );
  const selectById = db.prepare('SELECT * FROM teams WHERE id = ?');
  const selectAll = db.prepare('SELECT * FROM teams ORDER BY name');
  const deleteById = db.prepare('DELETE FROM teams WHERE id = ?');
  const updateKey = db.prepare('UPDATE teams SET depsera_api_key = ? WHERE id = ?');

  return {
    create(input: z.infer<typeof teamCreateSchema>): Team {
      const data = teamCreateSchema.parse(input);
      const id = nanoid(12);
      insert.run(id, data.name, data.depsera_api_key ?? null, data.notes ?? null);
      const row = selectById.get(id) as TeamRow;
      return rowToTeam(row);
    },

    get(id: string): Team | null {
      const row = selectById.get(id) as TeamRow | undefined;
      return row ? rowToTeam(row) : null;
    },

    list(): Team[] {
      const rows = selectAll.all() as TeamRow[];
      return rows.map(rowToTeam);
    },

    update(id: string, patch: z.infer<typeof teamUpdateSchema>): Team | null {
      const data = teamUpdateSchema.parse(patch);
      const fields: string[] = [];
      const values: unknown[] = [];
      for (const [k, v] of Object.entries(data)) {
        if (v === undefined) continue;
        fields.push(`${k} = ?`);
        values.push(v);
      }
      if (fields.length === 0) return this.get(id);
      values.push(id);
      db.prepare(`UPDATE teams SET ${fields.join(', ')} WHERE id = ?`).run(...values);
      return this.get(id);
    },

    delete(id: string): boolean {
      const res = deleteById.run(id);
      return res.changes > 0;
    },

    setApiKey(id: string, key: string | null): Team | null {
      updateKey.run(key, id);
      return this.get(id);
    },
  };
}

export type TeamsRepo = ReturnType<typeof createTeamsRepo>;
