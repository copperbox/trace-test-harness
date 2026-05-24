import { describe, expect, it } from 'vitest';
import { rebalance } from './SpanKindsEditor';
import type { SpanKindWeights } from '../api/types';

const EPS = 1e-6;

function sumOf(w: SpanKindWeights): number {
  return w.SERVER + w.CLIENT + w.PRODUCER + w.CONSUMER + w.INTERNAL;
}

describe('rebalance', () => {
  it('keeps the sum at 1 when one slider is moved', () => {
    const start: SpanKindWeights = { SERVER: 0.2, CLIENT: 0.2, PRODUCER: 0.2, CONSUMER: 0.2, INTERNAL: 0.2 };
    const next = rebalance(start, 'CLIENT', 0.5);
    expect(next.CLIENT).toBeCloseTo(0.5, 6);
    expect(sumOf(next)).toBeCloseTo(1, 6);
  });

  it('scales other weights proportionally', () => {
    const start: SpanKindWeights = { SERVER: 0.4, CLIENT: 0.2, PRODUCER: 0.2, CONSUMER: 0.1, INTERNAL: 0.1 };
    const next = rebalance(start, 'CLIENT', 0.5);
    // others (SERVER, PRODUCER, CONSUMER, INTERNAL) summed 0.8, scale to 0.5
    const expectedScale = 0.5 / 0.8;
    expect(next.SERVER).toBeCloseTo(0.4 * expectedScale, 6);
    expect(next.PRODUCER).toBeCloseTo(0.2 * expectedScale, 6);
    expect(sumOf(next)).toBeCloseTo(1, 6);
  });

  it('distributes evenly to others when all others are 0', () => {
    const start: SpanKindWeights = { SERVER: 0, CLIENT: 1, PRODUCER: 0, CONSUMER: 0, INTERNAL: 0 };
    const next = rebalance(start, 'CLIENT', 0.6);
    expect(next.CLIENT).toBeCloseTo(0.6, 6);
    expect(next.SERVER).toBeCloseTo(0.1, 6);
    expect(next.PRODUCER).toBeCloseTo(0.1, 6);
    expect(next.CONSUMER).toBeCloseTo(0.1, 6);
    expect(next.INTERNAL).toBeCloseTo(0.1, 6);
    expect(sumOf(next)).toBeCloseTo(1, 6);
  });

  it('clamps input to [0,1]', () => {
    const start: SpanKindWeights = { SERVER: 0.2, CLIENT: 0.2, PRODUCER: 0.2, CONSUMER: 0.2, INTERNAL: 0.2 };
    const high = rebalance(start, 'CLIENT', 1.5);
    expect(high.CLIENT).toBeCloseTo(1, 6);
    expect(sumOf(high)).toBeCloseTo(1, EPS);
    const low = rebalance(start, 'CLIENT', -0.3);
    expect(low.CLIENT).toBeCloseTo(0, 6);
    expect(sumOf(low)).toBeCloseTo(1, EPS);
  });
});
