import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ServiceDetail from './ServiceDetail';
import type { DependencyRecord, ServiceRecord, Team, ToggleState } from '../api/types';

type FetchCall = { url: string; init?: RequestInit };

const SERVICE_ID = 's1';

function makeService(overrides: Partial<ServiceRecord> = {}): ServiceRecord {
  return {
    id: SERVICE_ID,
    teamId: 't1',
    name: 'orders-service',
    httpPort: 4101,
    healthFormat: 'default',
    isRunning: false,
    emitIntervalMs: 5000,
    ...overrides
  };
}

function makeToggles(overrides: Partial<ToggleState> = {}): ToggleState {
  return {
    health_state: 'ok',
    circuit_breaker_force_open: false,
    skipped_deps: [],
    latency_profile: 'baseline',
    latency_unit: 'ms',
    histogram_enabled: false,
    error_rate_pct: 0,
    error_5xx_pct: 0,
    error_4xx_pct: 0,
    span_kinds: { SERVER: 0.2, CLIENT: 0.2, PRODUCER: 0.2, CONSUMER: 0.2, INTERNAL: 0.2 },
    attribute_groups: ['http'],
    structured_attrs: false,
    unknown_service_name: false,
    new_external_dep: false,
    dep_name_for_match: null,
    custom_metric_names: {},
    partial_push: false,
    spans_per_emit: 1,
    force_rate_limit: false,
    ...overrides
  };
}

function makeDeps(): DependencyRecord[] {
  return [
    { id: 'd1', fromServiceId: SERVICE_ID, toServiceId: 's2', externalName: null, depType: 'rest' }
  ];
}

function makeTeams(): Team[] {
  return [{ id: 't1', name: 'Orders Team', notes: null, hasApiKey: true, apiKeyHint: 'dps_••••aa' }];
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

let calls: FetchCall[] = [];
let service = makeService();
let toggles = makeToggles();

function defaultFetch(url: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? 'GET';
  calls.push({ url, init });
  if (url === `/api/services/${SERVICE_ID}` && method === 'GET') return Promise.resolve(jsonResponse(service));
  if (url === `/api/services/${SERVICE_ID}/toggles` && method === 'GET') return Promise.resolve(jsonResponse(toggles));
  if (url === `/api/services/${SERVICE_ID}/toggles` && method === 'PUT') {
    const body = init?.body ? JSON.parse(init.body as string) : {};
    toggles = { ...toggles, ...body };
    return Promise.resolve(jsonResponse(toggles));
  }
  if (url === `/api/services/${SERVICE_ID}/start` && method === 'POST') {
    service = { ...service, isRunning: true };
    return Promise.resolve(jsonResponse({ ok: true }));
  }
  if (url === `/api/services/${SERVICE_ID}/stop` && method === 'POST') {
    service = { ...service, isRunning: false };
    return Promise.resolve(jsonResponse({ ok: true }));
  }
  if (url === `/api/services/${SERVICE_ID}/burst` && method === 'POST') {
    return Promise.resolve(jsonResponse({ ok: true, tickResult: { sent: 25 } }));
  }
  if (url === '/api/dependencies' && method === 'GET') return Promise.resolve(jsonResponse(makeDeps()));
  if (url === '/api/teams' && method === 'GET') return Promise.resolve(jsonResponse(makeTeams()));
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
    <MemoryRouter initialEntries={[`/services/${SERVICE_ID}`]}>
      <Routes>
        <Route path="/services/:id" element={<ServiceDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  calls = [];
  service = makeService();
  toggles = makeToggles();
  installFetch();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ServiceDetail page', () => {
  it('renders the service name and toggle catalog', async () => {
    renderPage();
    expect(await screen.findByText('orders-service')).toBeTruthy();
    // a few group headings exist
    expect(screen.getByText(/Health & state/i)).toBeTruthy();
    expect(screen.getByText(/Latency$/i)).toBeTruthy();
    expect(screen.getByText(/Errors$/i)).toBeTruthy();
  });

  it('enables Save when error_rate_pct changes and PUTs the new value', async () => {
    renderPage();
    await screen.findByText('orders-service');

    const saveBtn = screen.getByRole('button', { name: /^Save$/i }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    const input = screen.getByLabelText('error_rate_pct') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '50' } });

    await waitFor(() => {
      const btn = screen.getByRole('button', { name: /^Save$/i }) as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    });

    await waitFor(() => {
      const put = calls.find((c) => c.init?.method === 'PUT' && c.url === `/api/services/${SERVICE_ID}/toggles`);
      expect(put).toBeTruthy();
      const body = JSON.parse(put!.init!.body as string);
      expect(body.error_rate_pct).toBe(50);
    });
  });

  it('clicks Start and posts to start endpoint', async () => {
    renderPage();
    await screen.findByText('orders-service');
    const startBtn = screen.getByRole('button', { name: /^Start$/ });

    await act(async () => {
      fireEvent.click(startBtn);
    });

    await waitFor(() => {
      const post = calls.find((c) => c.init?.method === 'POST' && c.url === `/api/services/${SERVICE_ID}/start`);
      expect(post).toBeTruthy();
    });
  });

  it('fires a burst with the entered span count', async () => {
    renderPage();
    await screen.findByText('orders-service');
    const burstInput = screen.getByLabelText(/Span count/i) as HTMLInputElement;
    fireEvent.change(burstInput, { target: { value: '25' } });
    const fireBtn = screen.getByRole('button', { name: /Fire burst/i });

    await act(async () => {
      fireEvent.click(fireBtn);
    });

    await waitFor(() => {
      const post = calls.find((c) => c.init?.method === 'POST' && c.url === `/api/services/${SERVICE_ID}/burst`);
      expect(post).toBeTruthy();
      const body = JSON.parse(post!.init!.body as string);
      expect(body.spanCount).toBe(25);
    });

    expect(await screen.findByText(/Last tick result/i)).toBeTruthy();
  });

  it('rebalances span_kinds sliders to maintain sum 1', async () => {
    renderPage();
    await screen.findByText('orders-service');
    const clientSlider = screen.getByLabelText('CLIENT weight') as HTMLInputElement;
    fireEvent.change(clientSlider, { target: { value: '0.5' } });

    await waitFor(() => {
      const sliders = ['SERVER weight', 'CLIENT weight', 'PRODUCER weight', 'CONSUMER weight', 'INTERNAL weight']
        .map((n) => (screen.getByLabelText(n) as HTMLInputElement).value)
        .map((v) => Number(v));
      const sum = sliders.reduce((a, b) => a + b, 0);
      expect(Math.abs(sum - 1)).toBeLessThan(1e-3);
    });
  });
});
