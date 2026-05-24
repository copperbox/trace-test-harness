import type Database from 'better-sqlite3';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { Dependency, DependencyAttrs, DepType } from './types';
import { dependencyCreateSchema } from './schemas';

type DependencyRow = {
  id: string;
  from_service_id: string;
  to_service_id: string | null;
  external_name: string | null;
  dep_type: string;
  attrs_json: string | null;
};

function rowToDependency(row: DependencyRow): Dependency {
  return {
    id: row.id,
    from_service_id: row.from_service_id,
    to_service_id: row.to_service_id,
    external_name: row.external_name,
    dep_type: row.dep_type as DepType,
    attrs: row.attrs_json ? (JSON.parse(row.attrs_json) as DependencyAttrs) : null,
  };
}

export function createDependenciesRepo(db: Database.Database) {
  const insert = db.prepare(
    `INSERT INTO dependencies
      (id, from_service_id, to_service_id, external_name, dep_type, attrs_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const selectById = db.prepare('SELECT * FROM dependencies WHERE id = ?');
  const selectAll = db.prepare('SELECT * FROM dependencies');
  const selectByFrom = db.prepare('SELECT * FROM dependencies WHERE from_service_id = ?');
  const selectByTo = db.prepare('SELECT * FROM dependencies WHERE to_service_id = ?');
  const selectByFromAndTo = db.prepare(
    'SELECT * FROM dependencies WHERE from_service_id = ? AND to_service_id = ?',
  );
  const deleteById = db.prepare('DELETE FROM dependencies WHERE id = ?');

  return {
    create(input: z.infer<typeof dependencyCreateSchema>): Dependency {
      const data = dependencyCreateSchema.parse(input);
      const id = nanoid(12);
      insert.run(
        id,
        data.from_service_id,
        data.to_service_id ?? null,
        data.external_name ?? null,
        data.dep_type,
        data.attrs ? JSON.stringify(data.attrs) : null,
      );
      const row = selectById.get(id) as DependencyRow;
      return rowToDependency(row);
    },

    get(id: string): Dependency | null {
      const row = selectById.get(id) as DependencyRow | undefined;
      return row ? rowToDependency(row) : null;
    },

    list(opts: { fromServiceId?: string; toServiceId?: string } = {}): Dependency[] {
      let rows: DependencyRow[];
      if (opts.fromServiceId && opts.toServiceId) {
        rows = selectByFromAndTo.all(opts.fromServiceId, opts.toServiceId) as DependencyRow[];
      } else if (opts.fromServiceId) {
        rows = selectByFrom.all(opts.fromServiceId) as DependencyRow[];
      } else if (opts.toServiceId) {
        rows = selectByTo.all(opts.toServiceId) as DependencyRow[];
      } else {
        rows = selectAll.all() as DependencyRow[];
      }
      return rows.map(rowToDependency);
    },

    delete(id: string): boolean {
      const res = deleteById.run(id);
      return res.changes > 0;
    },
  };
}

export type DependenciesRepo = ReturnType<typeof createDependenciesRepo>;
