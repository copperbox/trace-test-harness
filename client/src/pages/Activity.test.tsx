import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ActivityPage from './Activity';
import type { PushLogEntry, ServiceRecord } from '../api/types';

type FetchCall = { url: string; init?: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function makeServices(): ServiceRecord[] {
  return [
    { id: 's1', teamId: 't1', name: 'orders-service', httpPort: 4101, healthFormat: 'default', isRunning: false, emitIntervalMs: 5000 },
    { id: 's2', teamId: 't1', name: 'inventory-service', httpPort: 4102, healthFormat: 'default', isRunning: false, emitIntervalMs: 5000 }
  ];
}

function makeEntries(): PushLogEntry[] {
  return [
    { id: 1, serviceId: 's1', endpoint: '/v1/traces', statusCode: 200, responseBody: '{"ok":1}', emittedAt: 1_700_000_000_000, spanCount: 10, metricCount: null },
    { id: 2, serviceId: 's1', endpoint: '/v1/metrics', statusCode: 200, responseBody: null, emittedAt: 1_700_000_001_000, spanCount: null, metricCount: 5 },
    { id: 3, serviceId: 's2', endpoint: '/v1/traces', statusCode: 500, responseBody: 'boom', emittedAt: 1_700_000_002_000, spanCount: 3, metricCount: null }
  ];
}

let calls: FetchCall[] = [];
let entries: PushLogEntry[] = makeEntries();

function defaultFetch(url: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? 'GET';
  calls.push({ url, init });
  if (url.startsWith('/api/activity?') && method === 'GET') return Promise.resolve(jsonResponse(entries));
  if (url === '/api/services' && method === 'GET') return Promise.resolve(jsonResponse(makeServices()));
  return Promise.resolve(jsonResponse({ error: `unexpected ${method} ${url}` }, 500));
}

function installFetch() {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    return defaultFetch(url, init);
  });
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ActivityPage />
    </MemoryRouter>
  );
}

beforeEach(() => {
  calls = [];
  entries = makeEntries();
  installFetch();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ActivityPage', () => {
  it('renders one row per push entry', async () => {
    renderPage();
    await waitFor(() => {
      const rows = screen.getAllByTestId('activity-row');
      expect(rows.length).toBe(3);
    });
  });

  it('filters by endpoint, reducing visible rows', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getAllByTestId('activity-row').length).toBe(3);
    });

    const endpointSelect = screen.getByLabelText('Endpoint') as HTMLSelectElement;
    fireEvent.change(endpointSelect, { target: { value: '/v1/metrics' } });

    await waitFor(() => {
      const rows = screen.getAllByTestId('activity-row');
      expect(rows.length).toBe(1);
    });
  });

  it('pause stops auto-refresh; resume restarts it', async () => {
    vi.useFakeTimers();
    try {
      renderPage();
      // Initial load (microtask). Flush.
      await act(async () => {
        await Promise.resolve();
      });
      // Wait for the entries to actually load
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      const initialGetCount = calls.filter((c) => c.url.startsWith('/api/activity?')).length;
      expect(initialGetCount).toBeGreaterThanOrEqual(1);

      // Advance 2s — should trigger a poll.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
      const afterFirstPoll = calls.filter((c) => c.url.startsWith('/api/activity?')).length;
      expect(afterFirstPoll).toBeGreaterThan(initialGetCount);

      // Pause.
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      const afterPauseCount = calls.filter((c) => c.url.startsWith('/api/activity?')).length;

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      // No new polls during pause.
      const stillPausedCount = calls.filter((c) => c.url.startsWith('/api/activity?')).length;
      expect(stillPausedCount).toBe(afterPauseCount);

      // Resume.
      fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
      const afterResume = calls.filter((c) => c.url.startsWith('/api/activity?')).length;
      expect(afterResume).toBeGreaterThan(stillPausedCount);
    } finally {
      vi.useRealTimers();
    }
  });
});
