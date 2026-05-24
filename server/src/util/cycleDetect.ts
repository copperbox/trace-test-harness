// Cycle detection for dependency edges (servicesA -> servicesB).
// Returns true if adding edge from -> to would create a cycle in the existing edge set.
// External (to == null) edges never create cycles.

export interface Edge {
  fromServiceId: string;
  toServiceId: string | null;
}

export function wouldCreateCycle(
  existing: Edge[],
  from: string,
  to: string | null,
): boolean {
  if (!to) return false;
  if (from === to) return true;

  // Adjacency: from -> [to...]
  const adj = new Map<string, string[]>();
  for (const e of existing) {
    if (!e.toServiceId) continue;
    const list = adj.get(e.fromServiceId);
    if (list) list.push(e.toServiceId);
    else adj.set(e.fromServiceId, [e.toServiceId]);
  }
  // Add the proposed edge.
  const fromList = adj.get(from);
  if (fromList) fromList.push(to);
  else adj.set(from, [to]);

  // DFS from `to` — if we reach `from`, cycle.
  const stack = [to];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node === from) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    const nexts = adj.get(node);
    if (nexts) {
      for (const n of nexts) stack.push(n);
    }
  }
  return false;
}
