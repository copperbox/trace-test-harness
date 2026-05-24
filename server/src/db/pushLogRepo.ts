import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { PushLogEntry } from './types';
import { pushLogAppendSchema } from './schemas';

type PushLogRow = {
  id: number;
  service_id: string | null;
  endpoint: string;
  status_code: number | null;
  response_body: string | null;
  emitted_at: number;
  span_count: number | null;
  metric_count: number | null;
};

function rowToEntry(row: PushLogRow): PushLogEntry {
  return {
    id: row.id,
    service_id: row.service_id,
    endpoint: row.endpoint as PushLogEntry['endpoint'],
    status_code: row.status_code,
    response_body: row.response_body,
    emitted_at: row.emitted_at,
    span_count: row.span_count,
    metric_count: row.metric_count,
  };
}

export function createPushLogRepo(db: Database.Database) {
  const insert = db.prepare(
    `INSERT INTO push_log
      (service_id, endpoint, status_code, response_body, emitted_at, span_count, metric_count)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const selectById = db.prepare('SELECT * FROM push_log WHERE id = ?');
  const selectTail = db.prepare(
    'SELECT * FROM push_log ORDER BY emitted_at DESC, id DESC LIMIT ?',
  );
  const selectForService = db.prepare(
    'SELECT * FROM push_log WHERE service_id = ? ORDER BY emitted_at DESC, id DESC LIMIT ?',
  );

  return {
    append(input: z.infer<typeof pushLogAppendSchema>): PushLogEntry {
      const data = pushLogAppendSchema.parse(input);
      const emittedAt = Date.now();
      const res = insert.run(
        data.service_id,
        data.endpoint,
        data.status_code,
        data.response_body,
        emittedAt,
        data.span_count,
        data.metric_count,
      );
      const row = selectById.get(res.lastInsertRowid as number) as PushLogRow;
      return rowToEntry(row);
    },

    tail(limit: number): PushLogEntry[] {
      const rows = selectTail.all(limit) as PushLogRow[];
      return rows.map(rowToEntry);
    },

    listForService(service_id: string, limit: number): PushLogEntry[] {
      const rows = selectForService.all(service_id, limit) as PushLogRow[];
      return rows.map(rowToEntry);
    },
  };
}

export type PushLogRepo = ReturnType<typeof createPushLogRepo>;
