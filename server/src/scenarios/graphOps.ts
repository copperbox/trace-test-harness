import type { Dependency, Service } from '../db/types';

export interface Adjacency {
  forward: Map<string, string[]>;
  reverse: Map<string, string[]>;
}

export function buildAdjacency(deps: Dependency[]): Adjacency {
  const forward = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  for (const d of deps) {
    if (!d.to_service_id) continue;
    const from = d.from_service_id;
    const to = d.to_service_id;
    if (!forward.has(from)) forward.set(from, []);
    forward.get(from)!.push(to);
    if (!reverse.has(to)) reverse.set(to, []);
    reverse.get(to)!.push(from);
  }
  return { forward, reverse };
}

// BFS from start over reverse edges. Returns layers: [[start], [direct callers], ...].
export function bfsReverseFrom(startServiceId: string, deps: Dependency[]): string[][] {
  const { reverse } = buildAdjacency(deps);
  const seen = new Set<string>([startServiceId]);
  const layers: string[][] = [[startServiceId]];
  let frontier = [startServiceId];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const node of frontier) {
      const callers = reverse.get(node) ?? [];
      for (const c of callers) {
        if (seen.has(c)) continue;
        seen.add(c);
        next.push(c);
      }
    }
    if (next.length === 0) break;
    layers.push(next);
    frontier = next;
  }
  return layers;
}

// Services with no outgoing edges (graph leaves — bottom of the call chain).
export function leaves(services: Service[], deps: Dependency[]): string[] {
  const hasOut = new Set<string>();
  for (const d of deps) {
    if (d.to_service_id) hasOut.add(d.from_service_id);
  }
  return services.filter((s) => !hasOut.has(s.id)).map((s) => s.id);
}

// Services with no incoming edges (graph roots — top of the call chain).
export function roots(services: Service[], deps: Dependency[]): string[] {
  const hasIn = new Set<string>();
  for (const d of deps) {
    if (d.to_service_id) hasIn.add(d.to_service_id);
  }
  return services.filter((s) => !hasIn.has(s.id)).map((s) => s.id);
}
