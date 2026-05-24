import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TeamsPage from './Teams';
import type { Team } from '../api/types';

type FetchCall = { url: string; init?: RequestInit };

function makeTeams(): Team[] {
  return [
    { id: 't1', name: 'Edge Team', notes: 'frontend', hasApiKey: false, apiKeyHint: null },
    { id: 't2', name: 'Orders Team', notes: 'orders + db', hasApiKey: true, apiKeyHint: 'dps_••••cd12' }
  ];
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

let calls: FetchCall[] = [];
let fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;

function installFetch() {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    calls.push({ url, init });
    return fetchImpl(url, init);
  });
}

beforeEach(() => {
  calls = [];
  fetchImpl = async (url, init) => {
    if (url === '/api/teams' && (!init || !init.method || init.method === 'GET')) {
      return jsonResponse(makeTeams());
    }
    return jsonResponse({ error: 'unexpected route ' + url }, 500);
  };
  installFetch();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <TeamsPage />
    </MemoryRouter>
  );
}

describe('TeamsPage', () => {
  it('lists teams and shows differing key status badges', async () => {
    renderPage();
    expect(await screen.findByText('Edge Team')).toBeTruthy();
    expect(screen.getByText('Orders Team')).toBeTruthy();
    expect(screen.getByText('no key')).toBeTruthy();
    expect(screen.getByText('key on file')).toBeTruthy();
  });

  it('saves a new api key for a team without one', async () => {
    fetchImpl = async (url, init) => {
      const method = init?.method ?? 'GET';
      if (url === '/api/teams' && method === 'GET') return jsonResponse(makeTeams());
      if (url === '/api/teams/t1/api-key' && method === 'PUT') {
        return jsonResponse({
          id: 't1',
          name: 'Edge Team',
          notes: 'frontend',
          hasApiKey: true,
          apiKeyHint: 'dps_••••ab34'
        });
      }
      return jsonResponse({ error: 'unexpected ' + method + ' ' + url }, 500);
    };

    renderPage();
    const row = (await screen.findByText('Edge Team')).closest('button')!;
    fireEvent.click(row);

    const input = await screen.findByLabelText(/paste depsera api key/i);
    fireEvent.change(input, { target: { value: 'dps_xxxxxxxxxxxxxx' } });

    const saveBtn = screen.getByRole('button', { name: 'Save' });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      const put = calls.find((c) => c.init?.method === 'PUT' && c.url === '/api/teams/t1/api-key');
      expect(put).toBeTruthy();
      expect(put!.init!.body).toBe(JSON.stringify({ apiKey: 'dps_xxxxxxxxxxxxxx' }));
    });
  });

  it('does not render the raw key for a team with a key; shows the hint dimly', async () => {
    renderPage();
    const ordersBtn = (await screen.findByText('Orders Team')).closest('button')!;
    fireEvent.click(ordersBtn);

    expect(await screen.findByText('Key on file')).toBeTruthy();
    expect(screen.getByText('dps_••••cd12')).toBeTruthy();
    // No raw key string should ever surface
    expect(screen.queryByDisplayValue(/^dps_[A-Za-z0-9]{12,}$/)).toBeNull();
  });

  it('clears an api key after confirmation', async () => {
    fetchImpl = async (url, init) => {
      const method = init?.method ?? 'GET';
      if (url === '/api/teams' && method === 'GET') return jsonResponse(makeTeams());
      if (url === '/api/teams/t2/api-key' && method === 'DELETE') {
        return jsonResponse({
          id: 't2',
          name: 'Orders Team',
          notes: 'orders + db',
          hasApiKey: false,
          apiKeyHint: null
        });
      }
      return jsonResponse({ error: 'unexpected ' + method + ' ' + url }, 500);
    };

    renderPage();
    const ordersBtn = (await screen.findByText('Orders Team')).closest('button')!;
    fireEvent.click(ordersBtn);

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const clearBtn = await screen.findByRole('button', { name: 'Clear' });
    await act(async () => {
      fireEvent.click(clearBtn);
    });

    await waitFor(() => {
      const del = calls.find((c) => c.init?.method === 'DELETE' && c.url === '/api/teams/t2/api-key');
      expect(del).toBeTruthy();
    });
    confirmSpy.mockRestore();
  });

  it('shows validation error when submitting an empty new team name', async () => {
    renderPage();
    await screen.findByText('Edge Team');
    fireEvent.click(screen.getByRole('button', { name: 'New Team' }));

    const form = await screen.findByLabelText('Name');
    expect(form).toBeTruthy();
    const submit = screen.getByRole('button', { name: /create team/i });
    fireEvent.click(submit);

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((el) => /name is required/i.test(el.textContent ?? ''))).toBe(true);
  });

  it('renders an error banner if the server is unreachable', async () => {
    fetchImpl = async () => {
      throw new TypeError('failed to fetch');
    };
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(/failed to load teams/i.test(alert.textContent ?? '')).toBe(true);
    // sanity: assert no team rendered
    expect(within(alert).queryByText('Edge Team')).toBeNull();
  });
});
