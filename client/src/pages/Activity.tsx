import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { activityClient } from '../api/activityClient';
import { servicesClient } from '../api/servicesClient';
import { ApiError } from '../api/httpClient';
import type { PushLogEntry, ServiceRecord } from '../api/types';
import { StatusBadge } from '../components/StatusBadge';
import styles from './Activity.module.css';

const POLL_MS = 2000;

type EndpointFilter = 'all' | '/v1/traces' | '/v1/metrics';
type StatusFilter = 'all' | '2xx' | '4xx' | '5xx' | '0';

export default function ActivityPage() {
  const [entries, setEntries] = useState<PushLogEntry[]>([]);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [serviceFilter, setServiceFilter] = useState('');
  const [endpointFilter, setEndpointFilter] = useState<EndpointFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await activityClient.tail(100);
      setEntries(list);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'failed to load activity');
    }
  }, []);

  useEffect(() => {
    void load();
    void servicesClient
      .list()
      .then(setServices)
      .catch(() => setServices([]));
  }, [load]);

  useEffect(() => {
    if (paused) return;
    timerRef.current = setInterval(() => {
      void load();
    }, POLL_MS);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [paused, load]);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (serviceFilter && e.serviceId !== serviceFilter) return false;
      if (endpointFilter !== 'all' && e.endpoint !== endpointFilter) return false;
      if (statusFilter !== 'all') {
        const code = e.statusCode;
        if (statusFilter === '0' && code !== 0) return false;
        if (statusFilter === '2xx' && !(code >= 200 && code < 300)) return false;
        if (statusFilter === '4xx' && !(code >= 400 && code < 500)) return false;
        if (statusFilter === '5xx' && code < 500) return false;
      }
      return true;
    });
  }, [entries, serviceFilter, endpointFilter, statusFilter]);

  const summary = useMemo(() => {
    let totalSpans = 0;
    let errors = 0;
    for (const e of filtered) {
      totalSpans += e.spanCount ?? 0;
      if (e.statusCode === 0 || e.statusCode >= 400) errors++;
    }
    const errRate = filtered.length > 0 ? (errors / filtered.length) * 100 : 0;
    return { count: filtered.length, totalSpans, errRate };
  }, [filtered]);

  function toggleExpand(id: number) {
    setExpandedIds((curr) => {
      const next = new Set(curr);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className={styles.page}>
      <h1>Activity</h1>

      <div className={styles.toolbar}>
        <label className={styles.field}>
          Service
          <select value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)}>
            <option value="">All</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Endpoint
          <select
            value={endpointFilter}
            onChange={(e) => setEndpointFilter(e.target.value as EndpointFilter)}
          >
            <option value="all">Both</option>
            <option value="/v1/traces">/v1/traces</option>
            <option value="/v1/metrics">/v1/metrics</option>
          </select>
        </label>
        <label className={styles.field}>
          Status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
            <option value="all">All</option>
            <option value="2xx">2xx</option>
            <option value="4xx">4xx</option>
            <option value="5xx">5xx</option>
            <option value="0">Network (0)</option>
          </select>
        </label>
        <button type="button" onClick={() => setPaused((p) => !p)}>
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" onClick={() => void load()}>
          Refresh
        </button>
      </div>

      <div className={styles.summary}>
        <span>Pushes: <strong>{summary.count}</strong></span>
        <span>Spans: <strong>{summary.totalSpans}</strong></span>
        <span>Error rate: <strong>{summary.errRate.toFixed(1)}%</strong></span>
        <span>Auto-refresh: <strong>{paused ? 'paused' : 'on'}</strong></span>
      </div>

      {error ? (
        <div className={styles.banner} role="alert">
          {error}
        </div>
      ) : null}

      <table className={styles.table}>
        <thead>
          <tr>
            <th>Time</th>
            <th>Service</th>
            <th>Endpoint</th>
            <th>Status</th>
            <th>Spans</th>
            <th>Metrics</th>
            <th>Body</th>
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 ? (
            <tr>
              <td colSpan={7} style={{ color: '#666', padding: '0.75rem' }}>
                No activity matches.
              </td>
            </tr>
          ) : null}
          {filtered.map((e) => {
            const expanded = expandedIds.has(e.id);
            const body = e.responseBody ?? '';
            const isLong = body.length > 80;
            return (
              <tr key={e.id} data-testid="activity-row">
                <td>{new Date(e.emittedAt).toLocaleString()}</td>
                <td>
                  {e.serviceId ? (
                    <Link to={`/services/${encodeURIComponent(e.serviceId)}`}>{e.serviceId}</Link>
                  ) : (
                    '—'
                  )}
                </td>
                <td>{e.endpoint}</td>
                <td>
                  <StatusBadge code={e.statusCode} />
                </td>
                <td>{e.spanCount ?? '—'}</td>
                <td>{e.metricCount ?? '—'}</td>
                <td className={styles.bodyCell}>
                  {isLong && !expanded ? (
                    <span
                      className={styles.bodyTruncated}
                      onClick={() => toggleExpand(e.id)}
                      role="button"
                    >
                      {body.slice(0, 80)}… (click to expand)
                    </span>
                  ) : isLong ? (
                    <span
                      className={styles.bodyTruncated}
                      onClick={() => toggleExpand(e.id)}
                      role="button"
                    >
                      {body}
                    </span>
                  ) : (
                    body || '—'
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
