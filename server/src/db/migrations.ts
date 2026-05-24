import type Database from 'better-sqlite3';

interface Migration {
  version: number;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE teams (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        depsera_api_key TEXT,
        notes TEXT
      );

      CREATE TABLE services (
        id TEXT PRIMARY KEY,
        team_id TEXT NOT NULL REFERENCES teams(id),
        name TEXT NOT NULL,
        http_port INTEGER,
        health_format TEXT NOT NULL,
        schema_config_json TEXT,
        is_running INTEGER DEFAULT 0,
        emit_interval_ms INTEGER DEFAULT 5000,
        toggles_json TEXT NOT NULL
      );

      CREATE TABLE dependencies (
        id TEXT PRIMARY KEY,
        from_service_id TEXT NOT NULL REFERENCES services(id),
        to_service_id TEXT REFERENCES services(id),
        external_name TEXT,
        dep_type TEXT NOT NULL,
        attrs_json TEXT
      );

      CREATE TABLE scenario_runs (
        id TEXT PRIMARY KEY,
        scenario_key TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        status TEXT,
        params_json TEXT,
        log_json TEXT
      );

      CREATE TABLE push_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id TEXT,
        endpoint TEXT NOT NULL,
        status_code INTEGER,
        response_body TEXT,
        emitted_at INTEGER NOT NULL,
        span_count INTEGER,
        metric_count INTEGER
      );

      CREATE INDEX idx_services_team ON services(team_id);
      CREATE INDEX idx_deps_from ON dependencies(from_service_id);
      CREATE INDEX idx_deps_to ON dependencies(to_service_id);
      CREATE INDEX idx_push_log_emitted_at ON push_log(emitted_at);
      CREATE INDEX idx_push_log_service ON push_log(service_id);
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        depsera_base_url TEXT NOT NULL
      );
    `,
  },
];

export interface MigrationResult {
  applied: number;
  versions: number[];
}

export function runMigrations(db: Database.Database): MigrationResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM _migrations ORDER BY version')
    .all() as { version: number }[];
  const applied = new Set(appliedRows.map((r) => r.version));

  const pending = MIGRATIONS.filter((m) => !applied.has(m.version)).sort(
    (a, b) => a.version - b.version,
  );

  if (pending.length === 0) {
    return { applied: 0, versions: [] };
  }

  const insertVersion = db.prepare(
    'INSERT INTO _migrations (version, applied_at) VALUES (?, ?)',
  );

  const tx = db.transaction(() => {
    for (const m of pending) {
      db.exec(m.sql);
      insertVersion.run(m.version, Date.now());
    }
  });
  tx();

  return { applied: pending.length, versions: pending.map((m) => m.version) };
}
