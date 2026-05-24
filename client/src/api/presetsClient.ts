import { request } from './httpClient';
import type { PresetSummary } from './types';

export const presetsClient = {
  list(): Promise<PresetSummary[]> {
    return request<PresetSummary[]>('/presets');
  },
  load(key: string): Promise<{ ok: true }> {
    return request<{ ok: true }>(`/presets/${encodeURIComponent(key)}/load`, { method: 'POST' });
  }
};
