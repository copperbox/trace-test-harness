import type Database from 'better-sqlite3';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { ScenarioRun, ScenarioStatus, ScenarioLogEntry } from './types';
import { scenarioRunCreateSchema } from './schemas';

type ScenarioRunRow = {
  id: string;
  scenario_key: string;
  started_at: number;
  ended_at: number | null;
  status: string | null;
  params_json: string | null;
  log_json: string | null;
};

function rowToScenarioRun(row: ScenarioRunRow): ScenarioRun {
  return {
    id: row.id,
    scenario_key: row.scenario_key,
    started_at: row.started_at,
    ended_at: row.ended_at,
    status: row.status as ScenarioStatus | null,
    params: row.params_json ? (JSON.parse(row.params_json) as Record<string, unknown>) : null,
    log: row.log_json ? (JSON.parse(row.log_json) as ScenarioLogEntry[]) : null,
  };
}

export function createScenarioRunsRepo(db: Database.Database) {
  const insert = db.prepare(
    `INSERT INTO scenario_runs
      (id, scenario_key, started_at, ended_at, status, params_json, log_json)
     VALUES (?, ?, ?, NULL, 'running', ?, NULL)`,
  );
  const selectById = db.prepare('SELECT * FROM scenario_runs WHERE id = ?');
  const selectRecent = db.prepare(
    'SELECT * FROM scenario_runs ORDER BY started_at DESC LIMIT ?',
  );
  const markEndedStmt = db.prepare(
    'UPDATE scenario_runs SET ended_at = ?, status = ?, log_json = ? WHERE id = ?',
  );

  return {
    create(input: z.infer<typeof scenarioRunCreateSchema>): ScenarioRun {
      const data = scenarioRunCreateSchema.parse(input);
      const id = nanoid(12);
      insert.run(
        id,
        data.scenario_key,
        Date.now(),
        data.params ? JSON.stringify(data.params) : null,
      );
      const row = selectById.get(id) as ScenarioRunRow;
      return rowToScenarioRun(row);
    },

    markEnded(
      id: string,
      status: Exclude<ScenarioStatus, 'running'>,
      log: ScenarioLogEntry[] | null,
    ): ScenarioRun | null {
      markEndedStmt.run(Date.now(), status, log ? JSON.stringify(log) : null, id);
      return this.get(id);
    },

    get(id: string): ScenarioRun | null {
      const row = selectById.get(id) as ScenarioRunRow | undefined;
      return row ? rowToScenarioRun(row) : null;
    },

    list(opts: { limit?: number } = {}): ScenarioRun[] {
      const limit = opts.limit ?? 50;
      const rows = selectRecent.all(limit) as ScenarioRunRow[];
      return rows.map(rowToScenarioRun);
    },
  };
}

export type ScenarioRunsRepo = ReturnType<typeof createScenarioRunsRepo>;
