import { describe, expect, it } from 'vitest';
import { wouldCreateCycle } from './cycleDetect';
import type { DependencyRecord } from '../api/types';

function dep(id: string, from: string, to: string | null, externalName: string | null = null): DependencyRecord {
  return { id, fromServiceId: from, toServiceId: to, externalName, depType: 'rest' };
}

describe('wouldCreateCycle', () => {
  it('empty graph: any edge between distinct nodes is safe', () => {
    expect(wouldCreateCycle('a', 'b', [])).toBe(false);
  });

  it('self-loop is rejected', () => {
    expect(wouldCreateCycle('a', 'a', [])).toBe(true);
  });

  it('single edge: reverse would cycle', () => {
    const deps = [dep('d1', 'a', 'b')];
    expect(wouldCreateCycle('b', 'a', deps)).toBe(true);
    expect(wouldCreateCycle('a', 'c', deps)).toBe(false);
  });

  it('transitive cycle a->b->c, adding c->a cycles', () => {
    const deps = [dep('d1', 'a', 'b'), dep('d2', 'b', 'c')];
    expect(wouldCreateCycle('c', 'a', deps)).toBe(true);
    expect(wouldCreateCycle('c', 'd', deps)).toBe(false);
  });

  it('diamond is acyclic', () => {
    const deps = [
      dep('d1', 'a', 'b'),
      dep('d2', 'a', 'c'),
      dep('d3', 'b', 'd'),
      dep('d4', 'c', 'd')
    ];
    expect(wouldCreateCycle('a', 'd', deps)).toBe(false);
    expect(wouldCreateCycle('d', 'a', deps)).toBe(true);
  });

  it('external deps (toServiceId null) do not participate in cycle detection', () => {
    const deps = [dep('d1', 'a', null, 'stripe')];
    expect(wouldCreateCycle('a', 'b', deps)).toBe(false);
    // External node never appears as a from-source, so no cycle path can be built through it.
  });

  it('parallel paths but no cycle', () => {
    const deps = [dep('d1', 'a', 'b'), dep('d2', 'a', 'b')];
    expect(wouldCreateCycle('b', 'c', deps)).toBe(false);
    expect(wouldCreateCycle('b', 'a', deps)).toBe(true);
  });

  it('long chain cycle', () => {
    const deps = [
      dep('d1', 'a', 'b'),
      dep('d2', 'b', 'c'),
      dep('d3', 'c', 'd'),
      dep('d4', 'd', 'e')
    ];
    expect(wouldCreateCycle('e', 'a', deps)).toBe(true);
    expect(wouldCreateCycle('e', 'f', deps)).toBe(false);
  });
});
