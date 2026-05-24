import { request } from './httpClient';
import type { PushLogEntry } from './types';

export const activityClient = {
  tail(limit = 100): Promise<PushLogEntry[]> {
    return request<PushLogEntry[]>(`/activity?limit=${limit}`);
  },
  byService(id: string, limit = 100): Promise<PushLogEntry[]> {
    return request<PushLogEntry[]>(`/activity/by-service/${encodeURIComponent(id)}?limit=${limit}`);
  }
};
