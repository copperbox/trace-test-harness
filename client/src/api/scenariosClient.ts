import { request } from './httpClient';
import type { ScenarioRun, ScenarioSummary } from './types';

export const scenariosClient = {
  list(): Promise<ScenarioSummary[]> {
    return request<ScenarioSummary[]>('/scenarios');
  },
  run(key: string, params: Record<string, unknown>): Promise<{ runId: string; scenarioKey: string }> {
    return request<{ runId: string; scenarioKey: string }>(
      `/scenarios/${encodeURIComponent(key)}/run`,
      { method: 'POST', body: { params } }
    );
  },
  runs(limit = 20): Promise<ScenarioRun[]> {
    return request<ScenarioRun[]>(`/scenarios/runs?limit=${limit}`);
  },
  getRun(id: string): Promise<ScenarioRun> {
    return request<ScenarioRun>(`/scenarios/runs/${encodeURIComponent(id)}`);
  },
  async abort(id: string): Promise<void> {
    await request<{ ok: true }>(`/scenarios/runs/${encodeURIComponent(id)}/abort`, { method: 'POST' });
  }
};
