import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ScenariosPage from './Scenarios';
import type { ScenarioRun, ScenarioSummary, ServiceRecord } from '../api/types';

type FetchCall = { url: string; init?: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function makeScenarios(): ScenarioSummary[] {
  return [
    {
      key: 'cascade-failure',
      name: 'Cascade Failure',
      description: 'Walk upstream flipping health to critical',
      params: [
        { key: 'seedServiceId', label: 'Seed service', kind: 'serviceId' },
        { key: 'delayMs', label: 'Delay (ms)', kind: 'number', default: 1000 }
      ]
    },
    {
      key: 'auto-discover-burst',
      name: 'Auto-discover Burst',
      description: 'Emit spans with unknown peer names',
      params: [{ key: 'count', label: 'How many', kind: 'number', default: 5 }]
    }
  ];
}

function makeServices(): ServiceRecord[] {
  return [
    { id: 's1', teamId: 't1', name: 'orders-service', httpPort: 4101, healthFormat: 'default', isRunning: false, emitIntervalMs: 5000 }
  ];
}

function makeRuns(): ScenarioRun[] {
  return [
    {
      id: 'run-1',
      scenarioKey: 'cascade-failure',
      startedAt: 1_700_000_000_000,
      endedAt: null,
      status: 'running',
      params: {},
      log: [{ ts: 1_700_000_001_000, event: 'started' }]
    }
  ];
}

let calls: FetchCall[] = [];
let scenarios: ScenarioSummary[] = makeScenarios();
let runs: ScenarioRun[] = makeRuns();

function defaultFetch(url: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? 'GET';
  calls.push({ url, init });
  if (url === '/api/scenarios' && method === 'GET') return Promise.resolve(jsonResponse(scenarios));
  if (url === '/api/services' && method === 'GET') return Promise.resolve(jsonResponse(makeServices()));
  if (url.startsWith('/api/scenarios/runs?') && method === 'GET') return Promise.resolve(jsonResponse(runs));
  if (url.startsWith('/api/scenarios/runs/') && url.endsWith('/abort') && method === 'POST') {
    runs = runs.map((r) => (r.id === 'run-1' ? { ...r, status: 'aborted', endedAt: Date.now() } : r));
    return Promise.resolve(jsonResponse({ ok: true }));
  }
  if (url === '/api/scenarios/cascade-failure/run' && method === 'POST') {
    const newRun: ScenarioRun = {
      id: 'run-2',
      scenarioKey: 'cascade-failure',
      startedAt: Date.now(),
      endedAt: null,
      status: 'running',
      params: {},
      log: []
    };
    runs = [newRun, ...runs];
    return Promise.resolve(jsonResponse({ runId: 'run-2', scenarioKey: 'cascade-failure' }));
  }
  if (url.startsWith('/api/scenarios/runs/') && method === 'GET') {
    const id = url.split('/').pop()!;
    const run = runs.find((r) => r.id === id);
    return Promise.resolve(run ? jsonResponse(run) : jsonResponse({ error: 'not found' }, 404));
  }
  return Promise.resolve(jsonResponse({ error: `unexpected ${method} ${url}` }, 500));
}

function installFetch(impl: (url: string, init?: RequestInit) => Promise<Response> = defaultFetch) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    return impl(url, init);
  });
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ScenariosPage />
    </MemoryRouter>
  );
}

beforeEach(() => {
  calls = [];
  scenarios = makeScenarios();
  runs = makeRuns();
  installFetch();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ScenariosPage', () => {
  it('renders both scenario cards', async () => {
    renderPage();
    expect(await screen.findByText('Cascade Failure')).toBeTruthy();
    expect(screen.getByText('Auto-discover Burst')).toBeTruthy();
  });

  it('posts to /run with selected params when Run is clicked', async () => {
    renderPage();
    await screen.findByText('Cascade Failure');

    const select = (await screen.findByLabelText('Seed service')) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 's1' } });

    const card = screen.getByTestId('scenario-card-cascade-failure');
    const runBtn = card.querySelector('button')!;
    await act(async () => {
      fireEvent.click(runBtn);
    });

    await waitFor(() => {
      const post = calls.find((c) => c.init?.method === 'POST' && c.url === '/api/scenarios/cascade-failure/run');
      expect(post).toBeTruthy();
      const body = JSON.parse(post!.init!.body as string) as { params: Record<string, unknown> };
      expect(body.params.seedServiceId).toBe('s1');
      expect(body.params.delayMs).toBe(1000);
    });
  });

  it('renders recent runs and aborts a running one', async () => {
    renderPage();
    expect(await screen.findByText('cascade-failure')).toBeTruthy();
    const abortBtn = await screen.findByRole('button', { name: 'Abort' });

    await act(async () => {
      fireEvent.click(abortBtn);
    });

    await waitFor(() => {
      const post = calls.find((c) => c.init?.method === 'POST' && c.url === '/api/scenarios/runs/run-1/abort');
      expect(post).toBeTruthy();
    });
  });

  it('shows empty state when no scenarios registered', async () => {
    scenarios = [];
    renderPage();
    expect(await screen.findByText(/No scenarios registered yet/i)).toBeTruthy();
  });
});
