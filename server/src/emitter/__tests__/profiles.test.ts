import { describe, it, expect } from 'vitest';
import {
  convertUnit,
  histogramFromSamples,
  sampleLatencyBatch,
  sampleLatencyMs,
} from '../profiles';

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function stdev(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length);
}

describe('sampleLatencyMs — baseline', () => {
  it('clusters near baseline with stdev close to 15ms', () => {
    const rng = mulberry32(1);
    const samples = sampleLatencyBatch(
      { profile: 'baseline', tickIndex: 0, rng },
      10000,
    );
    expect(mean(samples)).toBeGreaterThan(45);
    expect(mean(samples)).toBeLessThan(55);
    expect(stdev(samples)).toBeGreaterThan(10);
    expect(stdev(samples)).toBeLessThan(20);
  });

  it('always returns at least 1', () => {
    const rng = mulberry32(7);
    const samples = sampleLatencyBatch(
      { profile: 'baseline', tickIndex: 0, baselineMs: 2, rng },
      5000,
    );
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(1);
  });
});

describe('sampleLatencyMs — p95_spike', () => {
  it('puts ~5% of samples above baseline*3', () => {
    const rng = mulberry32(2);
    const samples = sampleLatencyBatch(
      { profile: 'p95_spike', tickIndex: 0, baselineMs: 50, rng },
      10000,
    );
    const tail = samples.filter((s) => s > 150).length / samples.length;
    expect(tail).toBeGreaterThan(0.035);
    expect(tail).toBeLessThan(0.065);
  });
});

describe('sampleLatencyMs — p99_spike', () => {
  it('puts ~1% of samples above baseline*10', () => {
    const rng = mulberry32(3);
    const samples = sampleLatencyBatch(
      { profile: 'p99_spike', tickIndex: 0, baselineMs: 50, rng },
      10000,
    );
    const tail = samples.filter((s) => s > 500).length / samples.length;
    expect(tail).toBeGreaterThan(0.003);
    expect(tail).toBeLessThan(0.02);
  });
});

describe('sampleLatencyMs — sustained_high', () => {
  it('mean is ~baseline*4', () => {
    const rng = mulberry32(4);
    const samples = sampleLatencyBatch(
      { profile: 'sustained_high', tickIndex: 0, baselineMs: 50, rng },
      5000,
    );
    expect(mean(samples)).toBeGreaterThan(50 * 3);
    expect(mean(samples)).toBeLessThan(50 * 5);
  });
});

describe('sampleLatencyMs — recovery', () => {
  it('at tickIndex=0 is much greater than baseline', () => {
    const rng = mulberry32(5);
    const samples: number[] = [];
    for (let i = 0; i < 200; i++) {
      samples.push(
        sampleLatencyMs({ profile: 'recovery', tickIndex: 0, baselineMs: 50, rng }),
      );
    }
    expect(mean(samples)).toBeGreaterThan(50 * 2);
  });

  it('at tickIndex>=60 is roughly baseline', () => {
    const rng = mulberry32(6);
    const samples: number[] = [];
    for (let i = 0; i < 500; i++) {
      samples.push(
        sampleLatencyMs({ profile: 'recovery', tickIndex: 100, baselineMs: 50, rng }),
      );
    }
    expect(mean(samples)).toBeGreaterThan(40);
    expect(mean(samples)).toBeLessThan(60);
  });

  it('decays monotonically (in expectation) between tick 0 and tick 60', () => {
    const seeds = [11, 12, 13, 14, 15];
    const sampleAt = (tick: number) => {
      const xs: number[] = [];
      for (const seed of seeds) {
        const rng = mulberry32(seed + tick * 1000);
        for (let i = 0; i < 200; i++) {
          xs.push(
            sampleLatencyMs({ profile: 'recovery', tickIndex: tick, baselineMs: 50, rng }),
          );
        }
      }
      return mean(xs);
    };
    expect(sampleAt(0)).toBeGreaterThan(sampleAt(30));
    expect(sampleAt(30)).toBeGreaterThan(sampleAt(59));
  });
});

describe('histogramFromSamples', () => {
  it('sum(bucketCounts) === count', () => {
    const rng = mulberry32(20);
    const samples = sampleLatencyBatch(
      { profile: 'p95_spike', tickIndex: 0, rng },
      1000,
    );
    const h = histogramFromSamples(samples);
    const total = h.bucketCounts.reduce((a, b) => a + b, 0);
    expect(total).toBe(h.count);
    expect(h.count).toBe(1000);
  });

  it('min <= max and sum equals manual sum', () => {
    const samples = [1, 2, 3, 100, 200];
    const h = histogramFromSamples(samples);
    expect(h.min).toBeLessThanOrEqual(h.max);
    expect(h.sum).toBe(306);
    expect(h.min).toBe(1);
    expect(h.max).toBe(200);
  });

  it('bucketCounts length = bounds length + 1 (last bucket is +Inf)', () => {
    const h = histogramFromSamples([10, 20, 30], [5, 25]);
    expect(h.bucketCounts.length).toBe(3);
    // 10 -> (5,25] bucket index 1; 20 -> (5,25] bucket index 1; 30 -> >25 bucket index 2.
    expect(h.bucketCounts).toEqual([0, 2, 1]);
  });

  it('left-open right-closed boundaries', () => {
    const h = histogramFromSamples([5, 25], [5, 25]);
    // 5 lands in (−Inf, 5] = bucket 0; 25 lands in (5, 25] = bucket 1.
    expect(h.bucketCounts).toEqual([1, 1, 0]);
  });

  it('empty input gives zero count and zero min/max', () => {
    const h = histogramFromSamples([]);
    expect(h.count).toBe(0);
    expect(h.sum).toBe(0);
    expect(h.min).toBe(0);
    expect(h.max).toBe(0);
    expect(h.bucketCounts.every((c) => c === 0)).toBe(true);
  });
});

describe('convertUnit', () => {
  it('passes through ms', () => {
    expect(convertUnit(123, 'ms')).toBe(123);
  });

  it('divides by 1000 for s', () => {
    expect(convertUnit(1500, 's')).toBe(1.5);
  });
});
