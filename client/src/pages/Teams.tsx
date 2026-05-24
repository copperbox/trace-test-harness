import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { teamsClient } from '../api/teamsClient';
import { ApiError } from '../api/httpClient';
import type { Team } from '../api/types';
import { ApiKeyField } from '../components/ApiKeyField';
import styles from './Teams.module.css';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; teams: Team[] };

export default function TeamsPage() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const teams = await teamsClient.list();
      setState({ kind: 'ready', teams });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'failed to load teams';
      setState({ kind: 'error', message: msg });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className={styles.page}>
      <h1>Teams</h1>
      <p>Paste a per-team depsera API key here. Keys are never displayed after save.</p>

      <div className={styles.toolbar}>
        <button type="button" onClick={() => setShowNew((v) => !v)}>
          {showNew ? 'Cancel' : 'New Team'}
        </button>
        <button type="button" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      {showNew ? (
        <NewTeamForm
          onCreated={() => {
            setShowNew(false);
            void load();
          }}
        />
      ) : null}

      {state.kind === 'loading' ? <p>Loading teams...</p> : null}
      {state.kind === 'error' ? (
        <div className={styles.banner} role="alert">
          Failed to load teams: {state.message}
        </div>
      ) : null}
      {state.kind === 'ready' ? (
        <TeamsTable
          teams={state.teams}
          expandedId={expandedId}
          onToggleExpand={(id) => setExpandedId((curr) => (curr === id ? null : id))}
          onReload={() => void load()}
        />
      ) : null}
    </div>
  );
}

function TeamsTable({
  teams,
  expandedId,
  onToggleExpand,
  onReload
}: {
  teams: Team[];
  expandedId: string | null;
  onToggleExpand: (id: string) => void;
  onReload: () => void;
}) {
  if (teams.length === 0) {
    return <p>No teams yet. Create one to get started.</p>;
  }
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>Name</th>
          <th>API Key</th>
          <th>Notes</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {teams.map((team) => (
          <TeamRow
            key={team.id}
            team={team}
            expanded={expandedId === team.id}
            onToggle={() => onToggleExpand(team.id)}
            onReload={onReload}
          />
        ))}
      </tbody>
    </table>
  );
}

function TeamRow({
  team,
  expanded,
  onToggle,
  onReload
}: {
  team: Team;
  expanded: boolean;
  onToggle: () => void;
  onReload: () => void;
}) {
  async function handleDelete() {
    const ok = window.confirm(`Delete team "${team.name}"? This cannot be undone.`);
    if (!ok) return;
    try {
      await teamsClient.remove(team.id);
      onReload();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'failed to delete team';
      window.alert(msg);
    }
  }

  return (
    <>
      <tr>
        <td>
          <button
            type="button"
            onClick={onToggle}
            style={{ background: 'none', border: 'none', padding: 0, color: '#0366d6', cursor: 'pointer' }}
            aria-expanded={expanded}
          >
            {team.name}
          </button>
        </td>
        <td>
          {team.hasApiKey ? (
            <span className={`${styles.badge} ${styles.badgeOn}`}>key on file</span>
          ) : (
            <span className={`${styles.badge} ${styles.badgeOff}`}>no key</span>
          )}
        </td>
        <td style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {team.notes ?? ''}
        </td>
        <td>
          <button type="button" onClick={onToggle}>
            {expanded ? 'Close' : 'Edit'}
          </button>{' '}
          <button type="button" onClick={() => void handleDelete()}>
            Delete
          </button>
        </td>
      </tr>
      {expanded ? (
        <tr>
          <td colSpan={4} className={styles.detail}>
            <TeamDetail team={team} onReload={onReload} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function TeamDetail({ team, onReload }: { team: Team; onReload: () => void }) {
  const [name, setName] = useState(team.name);
  const [notes, setNotes] = useState(team.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Name is required');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await teamsClient.update(team.id, { name: trimmed, notes });
      onReload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'failed to save team');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className={styles.formRow}>
        <label htmlFor={`name-${team.id}`}>Name</label>
        <input
          id={`name-${team.id}`}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          disabled={busy}
        />
      </div>
      <div className={styles.formRow}>
        <label htmlFor={`notes-${team.id}`}>Notes</label>
        <textarea
          id={`notes-${team.id}`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={busy}
          rows={3}
        />
      </div>
      <div>
        <button type="button" onClick={() => void handleSave()} disabled={busy}>
          Save details
        </button>
      </div>
      {error ? <div className={styles.error} role="alert">{error}</div> : null}

      <hr style={{ margin: '1rem 0' }} />

      <ApiKeyField team={team} onSaved={onReload} onCleared={onReload} />
    </div>
  );
}

function NewTeamForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Name is required');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await teamsClient.create({ name: trimmed, notes: notes || undefined });
      setName('');
      setNotes('');
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'failed to create team');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className={styles.detail} style={{ marginBottom: '1rem' }}>
      <div className={styles.formRow}>
        <label htmlFor="new-team-name">Name</label>
        <input
          id="new-team-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          disabled={busy}
        />
      </div>
      <div className={styles.formRow}>
        <label htmlFor="new-team-notes">Notes</label>
        <textarea
          id="new-team-notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={busy}
          rows={3}
        />
      </div>
      <button type="submit" disabled={busy}>
        Create team
      </button>
      {error ? <div className={styles.error} role="alert">{error}</div> : null}
    </form>
  );
}
