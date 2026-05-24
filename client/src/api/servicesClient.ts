import { request } from './httpClient';
import type {
  ServiceRecord,
  CreateServiceInput,
  UpdateServiceInput,
  ToggleState,
  BurstRequest,
  BurstResponse
} from './types';

export interface BulkLifecycleResult {
  started?: string[];
  stopped?: string[];
  skipped: string[];
  errors: Array<{ id: string; message: string }>;
}

export const servicesClient = {
  list(): Promise<ServiceRecord[]> {
    return request<ServiceRecord[]>('/services');
  },
  get(id: string): Promise<ServiceRecord> {
    return request<ServiceRecord>(`/services/${encodeURIComponent(id)}`);
  },
  create(input: CreateServiceInput): Promise<ServiceRecord> {
    return request<ServiceRecord>('/services', { method: 'POST', body: input });
  },
  update(id: string, input: UpdateServiceInput): Promise<ServiceRecord> {
    return request<ServiceRecord>(`/services/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input
    });
  },
  remove(id: string): Promise<{ ok: true }> {
    return request<{ ok: true }>(`/services/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  getToggles(id: string): Promise<ToggleState> {
    return request<ToggleState>(`/services/${encodeURIComponent(id)}/toggles`);
  },
  updateToggles(id: string, patch: Partial<ToggleState>): Promise<ToggleState> {
    return request<ToggleState>(`/services/${encodeURIComponent(id)}/toggles`, {
      method: 'PUT',
      body: patch
    });
  },
  start(id: string): Promise<{ ok: true }> {
    return request<{ ok: true }>(`/services/${encodeURIComponent(id)}/start`, { method: 'POST' });
  },
  stop(id: string): Promise<{ ok: true }> {
    return request<{ ok: true }>(`/services/${encodeURIComponent(id)}/stop`, { method: 'POST' });
  },
  startAll(): Promise<BulkLifecycleResult> {
    return request<BulkLifecycleResult>('/services/start-all', { method: 'POST' });
  },
  stopAll(): Promise<BulkLifecycleResult> {
    return request<BulkLifecycleResult>('/services/stop-all', { method: 'POST' });
  },
  burst(id: string, opts: BurstRequest): Promise<BurstResponse> {
    return request<BurstResponse>(`/services/${encodeURIComponent(id)}/burst`, {
      method: 'POST',
      body: opts
    });
  }
};
