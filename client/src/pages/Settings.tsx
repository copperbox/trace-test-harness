import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { settingsClient } from '../api/settingsClient';
import { ApiError } from '../api/httpClient';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; serverUrl: string };

const pageStyle = { padding: '1.5rem', fontFamily: 'system-ui, sans-serif', maxWidth: 640 };
const inputStyle = { width: '100%', padding: '0.5rem', fontSize: '1rem', fontFamily: 'monospace' };
const bannerOk = { background: '#e6ffed', color: '#22863a', padding: '0.5rem 0.75rem', borderRadius: 4, marginTop: '0.75rem' };
const bannerErr = { background: '#ffeef0', color: '#86181d', padding: '0.5rem 0.75rem', borderRadius: 4, marginTop: '0.75rem' };

export default function SettingsPage() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const s = await settingsClient.get();
      setState({ kind: 'ready', serverUrl: s.depseraBaseUrl });
      setDraft(s.depseraBaseUrl);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'failed to load settings';
      setState({ kind: 'error', message: msg });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) {
      setError('Depsera URL is required');
      return;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      setError('Must start with http:// or https://');
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await settingsClient.update(trimmed);
      setState({ kind: 'ready', serverUrl: updated.depseraBaseUrl });
      setDraft(updated.depseraBaseUrl);
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'failed to save');
    } finally {
      setBusy(false);
    }
  }

  const dirty = state.kind === 'ready' && draft.trim() !== state.serverUrl;

  return (
    <div style={pageStyle}>
      <h1>Settings</h1>
      <p>Where to push OTLP telemetry. Applies to every emitter on next push (no restart needed).</p>

      {state.kind === 'loading' ? <p>Loading...</p> : null}
      {state.kind === 'error' ? (
        <div style={bannerErr} role="alert">Failed to load settings: {state.message}</div>
      ) : null}
      {state.kind === 'ready' ? (
        <form onSubmit={(e) => void handleSubmit(e)}>
          <label htmlFor="depsera-url" style={{ display: 'block', marginBottom: '0.25rem' }}>
            Depsera base URL
          </label>
          <input
            id="depsera-url"
            type="text"
            style={inputStyle}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setSaved(false);
              if (error) setError(null);
            }}
            placeholder="http://localhost:3001"
            disabled={busy}
          />
          <div style={{ fontSize: '0.85rem', color: '#666', marginTop: '0.25rem' }}>
            Current: <code>{state.serverUrl}</code>
          </div>
          <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem' }}>
            <button type="submit" disabled={busy || !dirty}>
              {busy ? 'Saving...' : 'Save'}
            </button>
            <button
              type="button"
              disabled={busy || !dirty}
              onClick={() => {
                setDraft(state.serverUrl);
                setError(null);
                setSaved(false);
              }}
            >
              Reset
            </button>
          </div>
          {error ? <div style={bannerErr} role="alert">{error}</div> : null}
          {saved && !dirty ? <div style={bannerOk}>Saved.</div> : null}
        </form>
      ) : null}
    </div>
  );
}
