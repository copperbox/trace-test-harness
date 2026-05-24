import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { scenariosClient } from '../api/scenariosClient';
import { servicesClient } from '../api/servicesClient';
import { ApiError } from '../api/httpClient';
import type { ScenarioRun, ScenarioSummary, ServiceRecord } from '../api/types';
import { ScenarioCard } from '../components/ScenarioCard';
import { StatusBadge } from '../components/StatusBadge';
import styles from './Scenarios.module.css';

const RUN_POLL_MS = 1500;

export default function ScenariosPage() {
  const [scenarios, setScenarios] = useState<ScenarioSummary[]>([]);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [runs, setRuns] = useState<ScenarioRun[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [scenariosLoaded, setScenariosLoaded] = useState(false);

  const pollersRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());

  const loadScenarios = useCallback(async () => {
    try {
      const list = await scenariosClient.list();
      setScenarios(list);
      setScenariosLoaded(true);
    } catch (err) {
      setScenarios([]);
      setScenariosLoaded(true);
      setError(err instanceof ApiError ? err.message : 'failed to load scenarios');
    }
  }, []);

  const loadServices = useCallback(async () => {
    try {
      const list = await servicesClient.list();
      setServices(list);
    } catch {
      setServices([]);
    }
  }, []);

  const loadRuns = useCallback(async () => {
    try {
      const list = await scenariosClient.runs(20);
      setRuns(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'failed to load runs');
    }
  }, []);

  useEffect(() => {
    void loadScenarios();
    void loadServices();
    void loadRuns();
  }, [loadScenarios, loadServices, loadRuns]);

  const startPolling = useCallback(
    (runId: string) => {
      const pollers = pollersRef.current;
      if (pollers.has(runId)) return;
      const handle = setInterval(async () => {
        try {
          const run = await scenariosClient.getRun(runId);
          setRuns((curr) => {
            const idx = curr.findIndex((r) => r.id === runId);
            if (idx === -1) return [run, ...curr];
            const copy = curr.slice();
            copy[idx] = run;
            return copy;
          });
          if (run.status !== 'running') {
            const h = pollers.get(runId);
            if (h) clearInterval(h);
            pollers.delete(runId);
          }
        } catch {
          /* keep polling */
        }
      }, RUN_POLL_MS);
      pollers.set(runId, handle);
    },
    []
  );

  useEffect(() => {
    return () => {
      for (const h of pollersRef.current.values()) clearInterval(h);
      pollersRef.current.clear();
    };
  }, []);

  const handleRun = useCallback(
    async (key: string, params: Record<string, unknown>) => {
      setError(null);
      try {
        const res = await scenariosClient.run(key, params);
        await loadRuns();
        startPolling(res.runId);
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'failed to run scenario';
        setError(msg);
        throw err;
      }
    },
    [loadRuns, startPolling]
  );

  const handleAbort = useCallback(
    async (runId: string) => {
      try {
        await scenariosClient.abort(runId);
        await loadRuns();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'failed to abort run');
      }
    },
    [loadRuns]
  );

  return (
    <div className={styles.page}>
      <h1>Scenarios</h1>
      {error ? (
        <div className={styles.banner} role="alert">
          {error}
        </div>
      ) : null}

      <div className={styles.layout}>
        <section>
          <h2>Available</h2>
          {scenariosLoaded && scenarios.length === 0 ? (
            <div className={styles.empty}>No scenarios registered yet.</div>
          ) : null}
          {scenarios.map((s) => (
            <ScenarioCard
              key={s.key}
              scenario={s}
              services={services}
              onRun={(params) => handleRun(s.key, params)}
            />
          ))}
        </section>

        <section>
          <h2>Recent runs</h2>
          <RecentRuns runs={runs} onAbort={handleAbort} />
        </section>
      </div>
    </div>
  );
}

function RecentRuns({
  runs,
  onAbort
}: {
  runs: ScenarioRun[];
  onAbort: (id: string) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (runs.length === 0) return <div className={styles.empty}>No runs yet.</div>;
  return (
    <table className={styles.runsTable}>
      <thead>
        <tr>
          <th>Scenario</th>
          <th>Started</th>
          <th>Status</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((run) => {
          const expanded = expandedId === run.id;
          return (
            <Fragment key={run.id}>
              <tr>
                <td>{run.scenarioKey}</td>
                <td>{new Date(run.startedAt).toLocaleString()}</td>
                <td>
                  <StatusBadge code={run.status} />
                </td>
                <td>
                  {run.status === 'running' ? (
                    <button type="button" onClick={() => onAbort(run.id)}>
                      Abort
                    </button>
                  ) : null}{' '}
                  <button
                    type="button"
                    onClick={() => setExpandedId((curr) => (curr === run.id ? null : run.id))}
                  >
                    {expanded ? 'Hide Log' : 'View Log'}
                  </button>
                </td>
              </tr>
              {expanded ? (
                <tr>
                  <td colSpan={4}>
                    <div className={styles.logBox}>
                      {run.log.length === 0
                        ? '(no log entries)'
                        : run.log
                            .map((e) => `[${new Date(e.ts).toLocaleTimeString()}] ${e.event}${e.data ? ' ' + JSON.stringify(e.data) : ''}`)
                            .join('\n')}
                    </div>
                  </td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
