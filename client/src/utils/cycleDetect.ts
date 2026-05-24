import type { DependencyRecord } from '../api/types';

/**
 * Returns true if adding an edge from `fromId` -> `toId` would create a cycle
 * in the current dependency graph. External dependencies (toServiceId === null)
 * are ignored — they're sinks that cannot point back.
 *
 * Pure DFS over the adjacency list. Used to gate edge creation client-side
 * before calling the API; the server is authoritative.
 */
export function wouldCreateCycle(
  fromId: string,
  toId: string,
  existingDeps: DependencyRecord[]
): boolean {
  if (fromId === toId) return true;

  // adjacency: serviceId -> set of downstream serviceIds (skip external)
  const adj = new Map<string, Set<string>>();
  for (const dep of existingDeps) {
    if (dep.toServiceId == null) continue;
    let set = adj.get(dep.fromServiceId);
    if (!set) {
      set = new Set();
      adj.set(dep.fromServiceId, set);
    }
    set.add(dep.toServiceId);
  }
  // hypothetical edge
  let set = adj.get(fromId);
  if (!set) {
    set = new Set();
    adj.set(fromId, set);
  }
  set.add(toId);

  // DFS from `toId`; if we can reach `fromId`, there's a cycle.
  const stack = [toId];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node === fromId) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    const next = adj.get(node);
    if (!next) continue;
    for (const n of next) stack.push(n);
  }
  return false;
}
