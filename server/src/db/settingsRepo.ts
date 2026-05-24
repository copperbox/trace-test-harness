import type Database from 'better-sqlite3';

export interface Settings {
  depseraBaseUrl: string;
}

type SettingsRow = {
  id: number;
  depsera_base_url: string;
};

function defaultBaseUrl(): string {
  return process.env.DEPSERA_BASE_URL ?? 'http://localhost:3001';
}

export function createSettingsRepo(db: Database.Database) {
  const select = db.prepare('SELECT * FROM settings WHERE id = 1');
  const upsert = db.prepare(
    `INSERT INTO settings (id, depsera_base_url) VALUES (1, ?)
     ON CONFLICT(id) DO UPDATE SET depsera_base_url = excluded.depsera_base_url`,
  );

  function ensureRow(): SettingsRow {
    const row = select.get() as SettingsRow | undefined;
    if (row) return row;
    upsert.run(defaultBaseUrl());
    return select.get() as SettingsRow;
  }

  return {
    get(): Settings {
      const row = ensureRow();
      return { depseraBaseUrl: row.depsera_base_url };
    },
    setDepseraBaseUrl(url: string): Settings {
      upsert.run(url);
      return this.get();
    },
  };
}

export type SettingsRepo = ReturnType<typeof createSettingsRepo>;
