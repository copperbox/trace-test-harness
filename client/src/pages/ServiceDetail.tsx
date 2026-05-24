import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError } from '../api/httpClient';
import { servicesClient } from '../api/servicesClient';
import { teamsClient } from '../api/teamsClient';
import { dependenciesClient } from '../api/dependenciesClient';
import type {
  DependencyRecord,
  ServiceRecord,
  Team,
  ToggleState
} from '../api/types';
import HealthGroup from '../components/toggleGroups/HealthGroup';
import LatencyGroup from '../components/toggleGroups/LatencyGroup';
import ErrorsGroup from '../components/toggleGroups/ErrorsGroup';
import SpanShapeGroup from '../components/toggleGroups/SpanShapeGroup';
import DiscoveryGroup from '../components/toggleGroups/DiscoveryGroup';
import SchemaGroup from '../components/toggleGroups/SchemaGroup';
import VolumeGroup from '../components/toggleGroups/VolumeGroup';
import styles from './ServiceDetail.module.css';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; service: ServiceRecord; toggles: ToggleState; deps: DependencyRecord[]; team: Team | null };

export default function ServiceDetail() {
  const { id } = useParams<{ id: string }>();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [draft, setDraft] = useState<ToggleState | null>(null);
  const [draftEmitInterval, setDraftEmitInterval] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastBurst, setLastBurst] = useState<unknown>(null);
  const [burstError, setBurstError] = useState<string | null>(null);
  const [burstCount, setBurstCount] = useState(50);
  const [burstBusy, setBurstBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setState({ kind: 'loading' });
    try {
      const [service, toggles, allDeps] = await Promise.all([
        servicesClient.get(id),
        servicesClient.getToggles(id),
        dependenciesClient.list()
      ]);
      const deps = allDeps.filter((d) => d.fromServiceId === id);
      let team: Team | null = null;
      try {
        const teams = await teamsClient.list();
        team = teams.find((t) => t.id === service.teamId) ?? null;
      } catch {
        team = null;
      }
      setState({ kind: 'ready', service, toggles, deps, team });
      setDraft(toggles);
      setDraftEmitInterval(service.emitIntervalMs);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'failed to load service';
      setState({ kind: 'error', message: msg });
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = useMemo(() => {
    if (state.kind !== 'ready' || !draft) return false;
    const togglesDiffer = JSON.stringify(draft) !== JSON.stringify(state.toggles);
    const emitDiffer = draftEmitInterval !== state.service.emitIntervalMs;
    return togglesDiffer || emitDiffer;
  }, [state, draft, draftEmitInterval]);

  const onPatch = useCallback((patch: Partial<ToggleState>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  async function handleSave() {
    if (!id || !draft || state.kind !== 'ready') return;
    setSaving(true);
    setActionError(null);
    try {
      await servicesClient.updateToggles(id, draft);
      if (draftEmitInterval !== null && draftEmitInterval !== state.service.emitIntervalMs) {
        await servicesClient.update(id, { emitIntervalMs: draftEmitInterval });
      }
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'save failed');
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    if (state.kind !== 'ready') return;
    setDraft(state.toggles);
    setDraftEmitInterval(state.service.emitIntervalMs);
    setActionError(null);
  }

  async function handleStartStop(action: 'start' | 'stop') {
    if (!id) return;
    setActionError(null);
    try {
      if (action === 'start') await servicesClient.start(id);
      else await servicesClient.stop(id);
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : `${action} failed`);
    }
  }

  async function handleBurst(e: FormEvent) {
    e.preventDefault();
    if (!id) return;
    setBurstError(null);
    setBurstBusy(true);
    try {
      const res = await servicesClient.burst(id, { spanCount: burstCount });
      setLastBurst(res.tickResult);
    } catch (err) {
      setBurstError(err instanceof ApiError ? err.message : 'burst failed');
    } finally {
      setBurstBusy(false);
    }
  }

  if (state.kind === 'loading') {
    return <div className={styles.page}>Loading service...</div>;
  }
  if (state.kind === 'error') {
    return (
      <div className={styles.page}>
        <div className={styles.banner} role="alert">
          Failed to load service: {state.message}
        </div>
      </div>
    );
  }

  const { service, deps, team } = state;
  if (!draft) return null;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>{service.name}</h1>
        <span className={styles.team}>{team?.name ?? service.teamId}</span>
        <span
          className={`${styles.dot} ${service.isRunning ? styles.dotRunning : styles.dotStopped}`}
          aria-label={service.isRunning ? 'running' : 'stopped'}
          title={service.isRunning ? 'running' : 'stopped'}
        />
        <span style={{ fontSize: 13, color: service.isRunning ? '#2da44e' : '#666' }}>
          {service.isRunning ? 'running' : 'stopped'}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" onClick={() => void handleStartStop('start')} disabled={service.isRunning}>
            Start
          </button>
          <button type="button" onClick={() => void handleStartStop('stop')} disabled={!service.isRunning}>
            Stop
          </button>
        </span>
      </div>

      {actionError ? (
        <div className={styles.banner} role="alert">{actionError}</div>
      ) : null}

      <div className={styles.burst}>
        <strong>Fire burst</strong>
        <form onSubmit={(e) => void handleBurst(e)} className={styles.burstRow}>
          <label htmlFor="burst-count">Span count</label>
          <input
            id="burst-count"
            type="number"
            min={1}
            max={10000}
            value={burstCount}
            onChange={(e) => setBurstCount(Math.max(1, Math.min(10000, Number(e.target.value) || 1)))}
            style={{ width: 100 }}
            disabled={burstBusy}
          />
          <button type="submit" disabled={burstBusy}>Fire burst</button>
        </form>
        {burstError ? <div className={styles.banner} role="alert">{burstError}</div> : null}
        {lastBurst !== null ? (
          <details>
            <summary>Last tick result</summary>
            <pre className={styles.tickResult}>{JSON.stringify(lastBurst, null, 2)}</pre>
          </details>
        ) : null}
      </div>

      <HealthGroup value={draft} onChange={onPatch} deps={deps} disabled={saving} />
      <LatencyGroup value={draft} onChange={onPatch} disabled={saving} />
      <ErrorsGroup value={draft} onChange={onPatch} disabled={saving} />
      <SpanShapeGroup value={draft} onChange={onPatch} disabled={saving} />
      <DiscoveryGroup value={draft} onChange={onPatch} disabled={saving} />
      <SchemaGroup value={draft} onChange={onPatch} disabled={saving} />
      <VolumeGroup
        value={draft}
        onChange={onPatch}
        emitIntervalMs={draftEmitInterval ?? service.emitIntervalMs}
        onEmitIntervalChange={(ms) => setDraftEmitInterval(ms)}
        disabled={saving}
      />

      <div className={styles.saveBar} role="region" aria-label="save bar">
        {dirty ? (
          <span className={styles.saveBarMsg}>Unsaved changes</span>
        ) : (
          <span style={{ color: '#666' }}>All changes saved</span>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button type="button" onClick={handleReset} disabled={!dirty || saving}>
            Reset
          </button>
          <button type="button" onClick={() => void handleSave()} disabled={!dirty || saving}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </span>
      </div>
    </div>
  );
}
