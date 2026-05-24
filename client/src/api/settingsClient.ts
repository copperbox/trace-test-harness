import { request } from './httpClient';

export interface Settings {
  depseraBaseUrl: string;
}

export const settingsClient = {
  get(): Promise<Settings> {
    return request<Settings>('/settings');
  },
  update(depseraBaseUrl: string): Promise<Settings> {
    return request<Settings>('/settings', { method: 'PUT', body: { depseraBaseUrl } });
  },
};
