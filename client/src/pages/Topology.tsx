import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type OnSelectionChangeParams
} from 'reactflow';
import { ApiError } from '../api/httpClient';
import { teamsClient } from '../api/teamsClient';
import { servicesClient } from '../api/servicesClient';
import { dependenciesClient } from '../api/dependenciesClient';
import { presetsClient } from '../api/presetsClient';
import type {
  DependencyRecord,
  DependencyType,
  HealthFormat,
  PresetSummary,
  ServiceRecord,
  Team
} from '../api/types';
import { wouldCreateCycle } from '../utils/cycleDetect';
import { applyDagreLayout } from '../utils/dagreLayout';
import TopologyCanvas from '../components/TopologyCanvas';
import styles from './Topology.module.css';

const EXTERNAL_SINK_ID = '__external_sink__';

const DEP_TYPES: DependencyType[] = ['rest', 'grpc', 'database', 'cache', 'message_queue', 'other'];
const HEALTH_FORMATS: HealthFormat[] = ['default', 'schema', 'prometheus', 'otlp_only'];

const TEAM_COLORS = ['#0366d6', '#d63384', '#198754', '#fd7e14', '#6f42c1', '#dc3545', '#0dcaf0', '#ffc107'];

function colorForTeam(teamId: string, teams: Team[]): string {
  const idx = Math.max(0, teams.findIndex((t) => t.id === teamId));
  return TEAM_COLORS[idx % TEAM_COLORS.length];
}

type PendingEdge = {
  source: string;
  target: string; // serviceId or EXTERNAL_SINK_ID
  externalName?: string;
};

export default function TopologyPage() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [dependencies, setDependencies] = useState<DependencyRecord[]>([]);
  const [presets, setPresets] = useState<PresetSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [pendingEdge, setPendingEdge] = useState<PendingEdge | null>(null);
  const [pendingDepType, setPendingDepType] = useState<DependencyType>('rest');
  const [pendingExternalName, setPendingExternalName] = useState('');
  const [selectedPreset, setSelectedPreset] = useState('');
  const [nodes, setNodes] = useState<Node[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showError = useCallback((msg: string) => {
    setError(msg);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setError(null), 5000);
  }, []);

  useEffect(() => () => {
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
  }, []);

  const loadAll = useCallback(async () => {
    const settle = async <T,>(p: Promise<T>, fallback: T): Promise<T> => {
      try {
        return await p;
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'load failed';
        showError(msg);
        return fallback;
      }
    };
    const [t, s, d, p] = await Promise.all([
      settle(teamsClient.list(), [] as Team[]),
      settle(servicesClient.list(), [] as ServiceRecord[]),
      settle(dependenciesClient.list(), [] as DependencyRecord[]),
      settle(presetsClient.list(), [] as PresetSummary[])
    ]);
    setTeams(t);
    setServices(s);
    setDependencies(d);
    setPresets(p);
  }, [showError]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Derive nodes + edges whenever the source-of-truth data changes.
  // Cosmetic positions live only inside `nodes`; user drags are preserved
  // by merging in existing positions where ids match.
  useEffect(() => {
    setNodes((prev) => {
      const byId = new Map(prev.map((n) => [n.id, n]));
      const next: Node[] = services.map((svc, i) => {
        const existing = byId.get(svc.id);
        const team = teams.find((t) => t.id === svc.teamId);
        return {
          id: svc.id,
          type: 'service',
          position: existing?.position ?? { x: 80 + (i % 5) * 220, y: 80 + Math.floor(i / 5) * 120 },
          data: {
            name: svc.name,
            teamName: team?.name ?? svc.teamId,
            teamColor: colorForTeam(svc.teamId, teams),
            isRunning: svc.isRunning
          }
        };
      });
      const hasExternalEdge = dependencies.some((d) => d.toServiceId == null);
      if (hasExternalEdge) {
        const existing = byId.get(EXTERNAL_SINK_ID);
        next.push({
          id: EXTERNAL_SINK_ID,
          type: 'externalSink',
          position: existing?.position ?? { x: 80, y: 80 + Math.ceil(services.length / 5) * 120 + 40 },
          data: { label: 'external' },
          draggable: true,
          selectable: false
        });
      }
      return next;
    });
  }, [services, teams, dependencies]);

  useEffect(() => {
    setEdges(() =>
      dependencies.map((d) => ({
        id: d.id,
        source: d.fromServiceId,
        target: d.toServiceId ?? EXTERNAL_SINK_ID,
        label: d.toServiceId == null ? `${d.depType} → ${d.externalName ?? ''}` : d.depType,
        data: { depType: d.depType, externalName: d.externalName }
      }))
    );
  }, [dependencies]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((ns) => applyNodeChanges(changes, ns));
  }, []);
  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setEdges((es) => applyEdgeChanges(changes, es));
  }, []);

  const onSelectionChange = useCallback((params: OnSelectionChangeParams) => {
    setSelectedEdgeId(params.edges[0]?.id ?? null);
    setSelectedNodeId(params.nodes[0]?.id ?? null);
  }, []);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      if (connection.source === connection.target) {
        showError('Self-dependencies are not allowed');
        return;
      }
      if (connection.target !== EXTERNAL_SINK_ID) {
        if (wouldCreateCycle(connection.source, connection.target, dependencies)) {
          showError('That edge would create a cycle and was rejected');
          return;
        }
      }
      setPendingEdge({ source: connection.source, target: connection.target });
      setPendingDepType('rest');
      setPendingExternalName('');
      // optimistic visual is omitted; canvas will refresh on success
      setEdges((es) => addEdge({ ...connection, id: `__pending__${Date.now()}`, animated: true }, es));
    },
    [dependencies, showError]
  );

  const cancelPending = useCallback(() => {
    setEdges((es) => es.filter((e) => !e.id.startsWith('__pending__')));
    setPendingEdge(null);
  }, []);

  const commitPending = useCallback(async () => {
    if (!pendingEdge) return;
    const isExternal = pendingEdge.target === EXTERNAL_SINK_ID;
    if (isExternal && !pendingExternalName.trim()) {
      showError('External name is required');
      return;
    }
    try {
      await dependenciesClient.create({
        fromServiceId: pendingEdge.source,
        toServiceId: isExternal ? undefined : pendingEdge.target,
        externalName: isExternal ? pendingExternalName.trim() : undefined,
        depType: pendingDepType
      });
      cancelPending();
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'failed to create dependency';
      showError(msg);
    }
  }, [pendingEdge, pendingExternalName, pendingDepType, cancelPending, loadAll, showError]);

  const handleAutoLayout = useCallback(() => {
    setNodes((ns) => applyDagreLayout(ns, edges, 'LR'));
  }, [edges]);

  const handleExport = useCallback(() => {
    const payload = {
      services: services.map((s) => ({
        id: s.id,
        team_id: s.teamId,
        name: s.name
      })),
      dependencies: dependencies.map((d) => ({
        from: d.fromServiceId,
        to: d.toServiceId,
        external_name: d.externalName,
        dep_type: d.depType
      }))
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'topology.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [services, dependencies]);

  const handleLoadPreset = useCallback(async () => {
    if (!selectedPreset) return;
    const ok = window.confirm(
      `Load preset "${selectedPreset}"? This replaces the current topology on the server.`
    );
    if (!ok) return;
    try {
      await presetsClient.load(selectedPreset);
      await loadAll();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'failed to load preset';
      showError(msg);
    }
  }, [selectedPreset, loadAll, showError]);

  const handleStartAll = useCallback(async () => {
    try {
      const res = await servicesClient.startAll();
      const started = res.started?.length ?? 0;
      if (res.errors.length > 0) {
        showError(`Started ${started}; ${res.errors.length} failed`);
      }
      await loadAll();
    } catch (err) {
      showError(err instanceof ApiError ? err.message : 'start-all failed');
    }
  }, [loadAll, showError]);

  const handleStopAll = useCallback(async () => {
    try {
      const res = await servicesClient.stopAll();
      if (res.errors.length > 0) {
        showError(`${res.errors.length} services failed to stop`);
      }
      await loadAll();
    } catch (err) {
      showError(err instanceof ApiError ? err.message : 'stop-all failed');
    }
  }, [loadAll, showError]);

  const runningCount = services.filter((s) => s.isRunning).length;
  const stoppedCount = services.length - runningCount;

  const handleDeleteSelected = useCallback(async () => {
    try {
      if (selectedEdgeId) {
        await dependenciesClient.remove(selectedEdgeId);
        setSelectedEdgeId(null);
        await loadAll();
      } else if (selectedNodeId && selectedNodeId !== EXTERNAL_SINK_ID) {
        await servicesClient.remove(selectedNodeId);
        setSelectedNodeId(null);
        await loadAll();
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'delete failed';
      showError(msg);
    }
  }, [selectedEdgeId, selectedNodeId, loadAll, showError]);

  return (
    <div className={styles.page}>
      <h1>Topology</h1>
      <p style={{ color: '#555', marginTop: 0 }}>
        Drop services and draw edges. No tiers — the graph is the source of truth.
      </p>

      {error ? (
        <div className={styles.banner} role="alert">
          {error}
        </div>
      ) : null}

      <div className={styles.toolbar}>
        <button type="button" onClick={() => setShowAdd((v) => !v)}>
          {showAdd ? 'Cancel' : 'Add Service'}
        </button>
        <button type="button" onClick={handleAutoLayout}>
          Auto Layout
        </button>
        <button type="button" onClick={handleExport}>
          Export JSON
        </button>
        <button type="button" onClick={() => void loadAll()}>
          Refresh
        </button>
        <button
          type="button"
          onClick={() => void handleStartAll()}
          disabled={stoppedCount === 0}
          title={`Start ${stoppedCount} stopped service(s)`}
        >
          Start All
        </button>
        <button
          type="button"
          onClick={() => void handleStopAll()}
          disabled={runningCount === 0}
          title={`Stop ${runningCount} running service(s)`}
        >
          Stop All
        </button>
        <button
          type="button"
          onClick={() => void handleDeleteSelected()}
          disabled={!selectedEdgeId && (!selectedNodeId || selectedNodeId === EXTERNAL_SINK_ID)}
        >
          Delete Selected
        </button>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>
          <label htmlFor="preset-select">Preset</label>
          <select
            id="preset-select"
            value={selectedPreset}
            onChange={(e) => setSelectedPreset(e.target.value)}
          >
            <option value="">-- choose --</option>
            {presets.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => void handleLoadPreset()} disabled={!selectedPreset}>
            Load Preset
          </button>
        </span>
      </div>

      {showAdd ? (
        <AddServiceForm
          teams={teams}
          onCancel={() => setShowAdd(false)}
          onCreated={async () => {
            setShowAdd(false);
            await loadAll();
          }}
          onError={showError}
        />
      ) : null}

      {pendingEdge ? (
        <PendingEdgeForm
          isExternal={pendingEdge.target === EXTERNAL_SINK_ID}
          depType={pendingDepType}
          externalName={pendingExternalName}
          onDepTypeChange={setPendingDepType}
          onExternalNameChange={setPendingExternalName}
          onCommit={() => void commitPending()}
          onCancel={cancelPending}
        />
      ) : null}

      <TopologyCanvas
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onSelectionChange={onSelectionChange}
      />

      <div className={styles.listPanel} aria-label="topology list">
        <div>
          <strong>Services ({services.length})</strong>
          <ul>
            {services.map((s) => (
              <li key={s.id} data-testid={`service-row-${s.id}`}>
                <span>{s.name}</span>
                <span style={{ color: '#888' }}>
                  ({teams.find((t) => t.id === s.teamId)?.name ?? s.teamId})
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <strong>Dependencies ({dependencies.length})</strong>
          <ul>
            {dependencies.map((d) => {
              const from = services.find((s) => s.id === d.fromServiceId)?.name ?? d.fromServiceId;
              const to = d.toServiceId
                ? services.find((s) => s.id === d.toServiceId)?.name ?? d.toServiceId
                : `external:${d.externalName}`;
              return (
                <li key={d.id} data-testid={`dep-row-${d.id}`}>
                  <span>
                    {from} → {to} ({d.depType})
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

function AddServiceForm({
  teams,
  onCancel,
  onCreated,
  onError
}: {
  teams: Team[];
  onCancel: () => void;
  onCreated: () => void | Promise<void>;
  onError: (msg: string) => void;
}) {
  const [name, setName] = useState('');
  const [teamId, setTeamId] = useState(teams[0]?.id ?? '');
  const [healthFormat, setHealthFormat] = useState<HealthFormat>('default');
  const [emitIntervalMs, setEmitIntervalMs] = useState(5000);
  const [busy, setBusy] = useState(false);

  // Keep teamId in sync if teams arrive after mount
  useEffect(() => {
    if (!teamId && teams[0]) setTeamId(teams[0].id);
  }, [teams, teamId]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      onError('Service name is required');
      return;
    }
    if (!teamId) {
      onError('A team is required');
      return;
    }
    setBusy(true);
    try {
      await servicesClient.create({
        name: trimmed,
        teamId,
        healthFormat,
        emitIntervalMs
      });
      setName('');
      await onCreated();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'failed to create service');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={(e) => void handleSubmit(e)} aria-label="add service form">
      <label htmlFor="svc-name">Name</label>
      <input
        id="svc-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        disabled={busy}
      />
      <label htmlFor="svc-team">Team</label>
      <select id="svc-team" value={teamId} onChange={(e) => setTeamId(e.target.value)} disabled={busy}>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <label htmlFor="svc-health">Health</label>
      <select
        id="svc-health"
        value={healthFormat}
        onChange={(e) => setHealthFormat(e.target.value as HealthFormat)}
        disabled={busy}
      >
        {HEALTH_FORMATS.map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
      </select>
      <label htmlFor="svc-emit">Emit ms</label>
      <input
        id="svc-emit"
        type="number"
        min={100}
        value={emitIntervalMs}
        onChange={(e) => setEmitIntervalMs(Number(e.target.value) || 0)}
        disabled={busy}
        style={{ width: 90 }}
      />
      <button type="submit" disabled={busy}>
        Create
      </button>
      <button type="button" onClick={onCancel} disabled={busy}>
        Cancel
      </button>
    </form>
  );
}

function PendingEdgeForm({
  isExternal,
  depType,
  externalName,
  onDepTypeChange,
  onExternalNameChange,
  onCommit,
  onCancel
}: {
  isExternal: boolean;
  depType: DependencyType;
  externalName: string;
  onDepTypeChange: (t: DependencyType) => void;
  onExternalNameChange: (s: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  return (
    <div className={styles.form} role="dialog" aria-label="dependency form">
      <strong>New dependency</strong>
      <label htmlFor="dep-type">Type</label>
      <select
        id="dep-type"
        value={depType}
        onChange={(e) => onDepTypeChange(e.target.value as DependencyType)}
      >
        {DEP_TYPES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
      {isExternal ? (
        <>
          <label htmlFor="dep-external">External name</label>
          <input
            id="dep-external"
            value={externalName}
            onChange={(e) => onExternalNameChange(e.target.value)}
            placeholder="e.g. stripe"
          />
        </>
      ) : null}
      <button type="button" onClick={onCommit}>
        Save
      </button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
