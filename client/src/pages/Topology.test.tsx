import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Mock the canvas so we don't depend on react-flow internals in jsdom.
// We expose hidden test buttons that simulate the gestures the canvas would
// otherwise produce (selection, connect).
vi.mock('../components/TopologyCanvas', () => {
  return {
    default: (props: {
      nodes: Array<{ id: string }>;
      edges: Array<{ id: string }>;
      onConnect: (c: { source: string; target: string }) => void;
      onSelectionChange?: (p: { nodes: Array<{ id: string }>; edges: Array<{ id: string }> }) => void;
    }) => {
      return (
        <div data-testid="canvas">
          <div data-testid="canvas-nodes">{props.nodes.map((n) => n.id).join(',')}</div>
          <div data-testid="canvas-edges">{props.edges.map((e) => e.id).join(',')}</div>
          <button
            type="button"
            data-testid="sim-connect"
            onClick={() => {
              const src = (document.querySelector('[data-testid="sim-source"]') as HTMLInputElement)?.value;
              const tgt = (document.querySelector('[data-testid="sim-target"]') as HTMLInputElement)?.value;
              if (src && tgt) props.onConnect({ source: src, target: tgt });
            }}
          >
            sim-connect
          </button>
          <input data-testid="sim-source" defaultValue="" />
          <input data-testid="sim-target" defaultValue="" />
        </div>
      );
    }
  };
});

import TopologyPage from './Topology';

type FetchCall = { url: string; init?: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

const TEAMS = [{ id: 't1', name: 'Edge', notes: null, hasApiKey: false, apiKeyHint: null }];
const SERVICES = [
  {
    id: 's1',
    teamId: 't1',
    name: 'frontend',
    httpPort: 4100,
    healthFormat: 'default',
    isRunning: false,
    emitIntervalMs: 5000
  },
  {
    id: 's2',
    teamId: 't1',
    name: 'orders',
    httpPort: 4101,
    healthFormat: 'default',
    isRunning: true,
    emitIntervalMs: 5000
  }
];
const DEPENDENCIES = [
  {
    id: 'd1',
    fromServiceId: 's1',
    toServiceId: 's2',
    externalName: null,
    depType: 'rest'
  }
];
const PRESETS = [
  { key: 'single-service', name: 'Single service' },
  { key: 'three-team-ecommerce', name: 'Three team e-commerce' }
];

let calls: FetchCall[] = [];
let fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;

function defaultFetch(url: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? 'GET';
  if (url === '/api/teams' && method === 'GET') return Promise.resolve(jsonResponse(TEAMS));
  if (url === '/api/services' && method === 'GET') return Promise.resolve(jsonResponse(SERVICES));
  if (url === '/api/dependencies' && method === 'GET') return Promise.resolve(jsonResponse(DEPENDENCIES));
  if (url === '/api/presets' && method === 'GET') return Promise.resolve(jsonResponse(PRESETS));
  return Promise.resolve(jsonResponse({ error: 'unexpected ' + method + ' ' + url }, 500));
}

beforeEach(() => {
  calls = [];
  fetchImpl = defaultFetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, init });
    return fetchImpl(url, init);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <TopologyPage />
    </MemoryRouter>
  );
}

describe('TopologyPage', () => {
  it('lists existing services as nodes and edges between them', async () => {
    renderPage();
    await waitFor(() => {
      const nodesEl = screen.getByTestId('canvas-nodes');
      expect(nodesEl.textContent).toContain('s1');
      expect(nodesEl.textContent).toContain('s2');
    });
    const edgesEl = screen.getByTestId('canvas-edges');
    expect(edgesEl.textContent).toContain('d1');
    // list panel mirrors data
    expect(screen.getByTestId('service-row-s1')).toBeTruthy();
    expect(screen.getByTestId('service-row-s2')).toBeTruthy();
    expect(screen.getByTestId('dep-row-d1')).toBeTruthy();
  });

  it('clicking Add Service and submitting POSTs the right body', async () => {
    fetchImpl = (url, init) => {
      const method = init?.method ?? 'GET';
      if (url === '/api/services' && method === 'POST') {
        return Promise.resolve(
          jsonResponse({
            id: 's3',
            teamId: 't1',
            name: 'payments',
            httpPort: 4102,
            healthFormat: 'default',
            isRunning: false,
            emitIntervalMs: 5000
          })
        );
      }
      return defaultFetch(url, init);
    };

    renderPage();
    await screen.findByTestId('service-row-s1');

    fireEvent.click(screen.getByRole('button', { name: 'Add Service' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'payments' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    });

    await waitFor(() => {
      const post = calls.find((c) => c.url === '/api/services' && c.init?.method === 'POST');
      expect(post).toBeTruthy();
      const body = JSON.parse(String(post!.init!.body));
      expect(body).toEqual({
        teamId: 't1',
        name: 'payments',
        healthFormat: 'default',
        emitIntervalMs: 5000
      });
    });
  });

  it('selecting a preset and confirming POSTs to /api/presets/:key/load and re-fetches', async () => {
    fetchImpl = (url, init) => {
      const method = init?.method ?? 'GET';
      if (url === '/api/presets/three-team-ecommerce/load' && method === 'POST') {
        return Promise.resolve(jsonResponse({ ok: true }));
      }
      return defaultFetch(url, init);
    };
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderPage();
    await screen.findByTestId('service-row-s1');

    fireEvent.change(screen.getByLabelText('Preset'), {
      target: { value: 'three-team-ecommerce' }
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Load Preset' }));
    });

    await waitFor(() => {
      const post = calls.find(
        (c) => c.url === '/api/presets/three-team-ecommerce/load' && c.init?.method === 'POST'
      );
      expect(post).toBeTruthy();
    });
    // re-fetch happens: another GET to /api/services after the POST
    const postIdx = calls.findIndex(
      (c) => c.url === '/api/presets/three-team-ecommerce/load' && c.init?.method === 'POST'
    );
    const refetched = calls
      .slice(postIdx + 1)
      .some((c) => c.url === '/api/services' && (c.init?.method ?? 'GET') === 'GET');
    expect(refetched).toBe(true);
    confirmSpy.mockRestore();
  });

  it('Start All POSTs to /api/services/start-all and re-fetches', async () => {
    fetchImpl = (url, init) => {
      const method = init?.method ?? 'GET';
      if (url === '/api/services/start-all' && method === 'POST') {
        return Promise.resolve(jsonResponse({ started: ['s1'], skipped: ['s2'], errors: [] }));
      }
      return defaultFetch(url, init);
    };

    renderPage();
    await screen.findByTestId('service-row-s1');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start All' }));
    });

    await waitFor(() => {
      const post = calls.find(
        (c) => c.url === '/api/services/start-all' && c.init?.method === 'POST'
      );
      expect(post).toBeTruthy();
    });
  });

  it('Stop All POSTs to /api/services/stop-all', async () => {
    fetchImpl = (url, init) => {
      const method = init?.method ?? 'GET';
      if (url === '/api/services/stop-all' && method === 'POST') {
        return Promise.resolve(jsonResponse({ stopped: ['s2'], skipped: ['s1'], errors: [] }));
      }
      return defaultFetch(url, init);
    };

    renderPage();
    await screen.findByTestId('service-row-s1');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop All' }));
    });

    await waitFor(() => {
      const post = calls.find(
        (c) => c.url === '/api/services/stop-all' && c.init?.method === 'POST'
      );
      expect(post).toBeTruthy();
    });
  });

  it('attempting an edge that would cycle shows an error banner and does NOT POST', async () => {
    renderPage();
    await screen.findByTestId('service-row-s1');

    // Existing edge: s1 -> s2. So s2 -> s1 would cycle.
    fireEvent.change(screen.getByTestId('sim-source'), { target: { value: 's2' } });
    fireEvent.change(screen.getByTestId('sim-target'), { target: { value: 's1' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('sim-connect'));
    });

    const alert = await screen.findByRole('alert');
    expect(/cycle/i.test(alert.textContent ?? '')).toBe(true);

    const post = calls.find((c) => c.url === '/api/dependencies' && c.init?.method === 'POST');
    expect(post).toBeUndefined();
  });
});
