import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import SettingsPage from './Settings';

type FetchCall = { url: string; init?: RequestInit };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let calls: FetchCall[] = [];
let fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;

beforeEach(() => {
  calls = [];
  fetchImpl = async (url, init) => {
    if (url === '/api/settings' && (!init || !init.method || init.method === 'GET')) {
      return jsonResponse({ depseraBaseUrl: 'http://localhost:3001' });
    }
    return jsonResponse({ error: 'unexpected ' + url }, 500);
  };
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

describe('SettingsPage', () => {
  it('loads and displays the current depsera URL', async () => {
    render(<SettingsPage />);
    await waitFor(() => {
      expect(screen.getByDisplayValue('http://localhost:3001')).toBeTruthy();
    });
  });

  it('PUT saves a new URL and re-renders current value', async () => {
    fetchImpl = async (url, init) => {
      const method = init?.method ?? 'GET';
      if (url === '/api/settings' && method === 'GET') {
        return jsonResponse({ depseraBaseUrl: 'http://localhost:3001' });
      }
      if (url === '/api/settings' && method === 'PUT') {
        return jsonResponse({ depseraBaseUrl: 'https://depsera.dev:8443' });
      }
      return jsonResponse({ error: 'unexpected' }, 500);
    };

    render(<SettingsPage />);
    const input = (await screen.findByDisplayValue('http://localhost:3001')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'https://depsera.dev:8443' } });
    const save = screen.getByRole('button', { name: /save/i });
    await act(async () => {
      fireEvent.click(save);
    });
    await waitFor(() => {
      const put = calls.find((c) => c.init?.method === 'PUT');
      expect(put).toBeTruthy();
      expect(put!.init!.body).toBe(JSON.stringify({ depseraBaseUrl: 'https://depsera.dev:8443' }));
    });
    expect(screen.getByText(/saved/i)).toBeTruthy();
  });

  it('rejects URLs missing http/https scheme client-side', async () => {
    render(<SettingsPage />);
    const input = (await screen.findByDisplayValue('http://localhost:3001')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'depsera.local' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    const alert = await screen.findByRole('alert');
    expect(/http:\/\/ or https:\/\//.test(alert.textContent ?? '')).toBe(true);
    expect(calls.find((c) => c.init?.method === 'PUT')).toBeUndefined();
  });

  it('shows an error banner if the server is unreachable', async () => {
    fetchImpl = async () => {
      throw new TypeError('failed to fetch');
    };
    render(<SettingsPage />);
    const alert = await screen.findByRole('alert');
    expect(/failed to load settings/i.test(alert.textContent ?? '')).toBe(true);
  });
});
