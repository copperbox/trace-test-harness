import { request } from './httpClient';
import type { Team, CreateTeamInput, UpdateTeamInput } from './types';

export const teamsClient = {
  list(): Promise<Team[]> {
    return request<Team[]>('/teams');
  },
  create(input: CreateTeamInput): Promise<Team> {
    return request<Team>('/teams', { method: 'POST', body: input });
  },
  update(id: string, input: UpdateTeamInput): Promise<Team> {
    return request<Team>(`/teams/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
  },
  remove(id: string): Promise<{ ok: true }> {
    return request<{ ok: true }>(`/teams/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  setApiKey(id: string, apiKey: string): Promise<Team> {
    return request<Team>(`/teams/${encodeURIComponent(id)}/api-key`, {
      method: 'PUT',
      body: { apiKey }
    });
  },
  clearApiKey(id: string): Promise<Team> {
    return request<Team>(`/teams/${encodeURIComponent(id)}/api-key`, { method: 'DELETE' });
  }
};
