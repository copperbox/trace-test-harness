import { describe, it, expect } from 'vitest';
import type { Dependency, Service } from '../../db/types';
import { buildAdjacency, bfsReverseFrom, leaves, roots } from '../graphOps';

function dep(from: string, to: string | null, id = `${from}-${to ?? 'ext'}`): Dependency {
  return {
    id,
    from_service_id: from,
    to_service_id: to,
    external_name: to ? null : 'external',
    dep_type: 'rest',
    attrs: null,
  };
}

function svc(id: string): Service {
  return {
    id,
    team_id: 't1',
    name: id,
    http_port: null,
    health_format: 'default',
    schema_config: null,
    is_running: false,
    emit_interval_ms: 5000,
    toggles: {
      health_state: 'ok',
      circuit_breaker_force_open: false,
      skipped_deps: [],
      latency_profile: 'baseline',
      latency_unit: 'ms',
      histogram_enabled: false,
      error_rate_pct: 0,
      error_5xx_pct: 0,
      error_4xx_pct: 0,
      span_kinds: { SERVER: 1, CLIENT: 1, PRODUCER: 0, CONSUMER: 0, INTERNAL: 0 },
      attribute_groups: ['http'],
      structured_attrs: false,
      unknown_service_name: false,
      new_external_dep: false,
      dep_name_for_match: null,
      custom_metric_names: {},
      partial_push: false,
      spans_per_emit: 5,
      force_rate_limit: false,
    },
  };
}

describe('buildAdjacency', () => {
  it('skips edges to external (to_service_id null)', () => {
    const deps = [dep('a', 'b'), dep('a', null)];
    const { forward, reverse } = buildAdjacency(deps);
    expect(forward.get('a')).toEqual(['b']);
    expect(reverse.get('b')).toEqual(['a']);
    expect(reverse.size).toBe(1);
  });
});

describe('bfsReverseFrom', () => {
  it('returns layered upstream callers', () => {
    // chain: a -> b -> c
    const deps = [dep('a', 'b'), dep('b', 'c')];
    const layers = bfsReverseFrom('c', deps);
    expect(layers).toEqual([['c'], ['b'], ['a']]);
  });

  it('handles fan-in', () => {
    // a -> c, b -> c
    const deps = [dep('a', 'c'), dep('b', 'c')];
    const layers = bfsReverseFrom('c', deps);
    expect(layers[0]).toEqual(['c']);
    expect(layers[1].sort()).toEqual(['a', 'b']);
  });

  it('isolated node returns single-layer', () => {
    expect(bfsReverseFrom('x', [])).toEqual([['x']]);
  });
});

describe('leaves / roots', () => {
  it('finds leaves and roots in a chain', () => {
    const services = [svc('a'), svc('b'), svc('c')];
    const deps = [dep('a', 'b'), dep('b', 'c')];
    expect(leaves(services, deps)).toEqual(['c']);
    expect(roots(services, deps)).toEqual(['a']);
  });
});
