import { useState } from 'react';
import { teamsClient } from '../api/teamsClient';
import { ApiError } from '../api/httpClient';
import type { Team } from '../api/types';

type Props = {
  team: Team;
  onSaved: () => void;
  onCleared: () => void;
};

const KEY_PREFIX = 'dps_';
const MIN_LEN = 16;

export function ApiKeyField({ team, onSaved, onCleared }: Props) {
  const [mode, setMode] = useState<'set' | 'present'>(team.hasApiKey ? 'present' : 'set');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function validate(value: string): string | null {
    if (!value.startsWith(KEY_PREFIX)) return `key must start with "${KEY_PREFIX}"`;
    if (value.length < MIN_LEN) return `key must be at least ${MIN_LEN} characters`;
    return null;
  }

  async function handleSave() {
    const validationError = validate(draft);
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await teamsClient.setApiKey(team.id, draft);
      setDraft('');
      setMode('present');
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'failed to save key');
    } finally {
      setBusy(false);
    }
  }

  async function handleClear() {
    const ok = window.confirm(`Clear API key for "${team.name}"? This cannot be undone.`);
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await teamsClient.clearApiKey(team.id);
      setMode('set');
      onCleared();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'failed to clear key');
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'present' && team.hasApiKey) {
    return (
      <div className="api-key-field">
        <div>
          <strong>Key on file</strong>{' '}
          {team.apiKeyHint ? (
            <span style={{ opacity: 0.55, fontFamily: 'monospace' }}>{team.apiKeyHint}</span>
          ) : null}
        </div>
        <div style={{ marginTop: 6 }}>
          <button type="button" disabled={busy} onClick={() => setMode('set')}>
            Replace
          </button>{' '}
          <button type="button" disabled={busy} onClick={handleClear}>
            Clear
          </button>
        </div>
        {error ? <div className="error" role="alert">{error}</div> : null}
      </div>
    );
  }

  return (
    <div className="api-key-field">
      <label htmlFor={`apikey-${team.id}`} style={{ display: 'block', marginBottom: 4 }}>
        Paste depsera API key
      </label>
      <input
        id={`apikey-${team.id}`}
        type="password"
        autoComplete="off"
        value={draft}
        placeholder="dps_..."
        onChange={(e) => {
          setDraft(e.target.value);
          if (error) setError(null);
        }}
        disabled={busy}
        style={{ width: '100%', maxWidth: 360, fontFamily: 'monospace' }}
      />
      <div style={{ marginTop: 6 }}>
        <button type="button" disabled={busy || draft.length === 0} onClick={handleSave}>
          Save
        </button>{' '}
        {team.hasApiKey ? (
          <button type="button" disabled={busy} onClick={() => { setDraft(''); setMode('present'); setError(null); }}>
            Cancel
          </button>
        ) : null}
      </div>
      {error ? <div className="error" role="alert" style={{ color: '#b00020', marginTop: 6 }}>{error}</div> : null}
    </div>
  );
}
