import { request } from './httpClient';
import type { DependencyRecord, CreateDependencyInput } from './types';

export const dependenciesClient = {
  list(): Promise<DependencyRecord[]> {
    return request<DependencyRecord[]>('/dependencies');
  },
  create(input: CreateDependencyInput): Promise<DependencyRecord> {
    return request<DependencyRecord>('/dependencies', { method: 'POST', body: input });
  },
  remove(id: string): Promise<{ ok: true }> {
    return request<{ ok: true }>(`/dependencies/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
};
