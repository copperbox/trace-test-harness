import { describe, it, expect } from 'vitest';
import { rollErrorBatch, rollErrorDecision } from '../errors';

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

describe('rollErrorDecision', () => {
  it('errorRatePct=0 never errors', () => {
    const rng = mulberry32(1);
    const rolls = rollErrorBatch({ errorRatePct: 0, rng }, 1000);
    expect(rolls.every((r) => r.isError === false)).toBe(true);
    expect(rolls.every((r) => r.statusCodeOtlp === 0)).toBe(true);
    expect(rolls.every((r) => r.httpStatus === undefined)).toBe(true);
  });

  it('errorRatePct=100 always errors', () => {
    const rng = mulberry32(2);
    const rolls = rollErrorBatch({ errorRatePct: 100, rng }, 1000);
    expect(rolls.every((r) => r.isError === true)).toBe(true);
    expect(rolls.every((r) => r.statusCodeOtlp === 2)).toBe(true);
  });

  it('errorRatePct=25 yields ~25% errors over 10k', () => {
    const rng = mulberry32(3);
    const rolls = rollErrorBatch({ errorRatePct: 25, rng }, 10000);
    const rate = rolls.filter((r) => r.isError).length / rolls.length;
    expect(rate).toBeGreaterThan(0.23);
    expect(rate).toBeLessThan(0.27);
  });

  it('with error5xxPct=50, ~half of errors carry a 5xx status', () => {
    const rng = mulberry32(4);
    const rolls = rollErrorBatch(
      { errorRatePct: 100, error5xxPct: 50, rng },
      5000,
    );
    const errors = rolls.filter((r) => r.isError);
    const fiveXx = errors.filter(
      (r) => r.httpStatus !== undefined && r.httpStatus >= 500 && r.httpStatus < 600,
    ).length;
    expect(fiveXx / errors.length).toBeGreaterThan(0.45);
    expect(fiveXx / errors.length).toBeLessThan(0.55);
  });

  it('5xx and 4xx are mutually exclusive on a single decision', () => {
    const rng = mulberry32(5);
    const rolls = rollErrorBatch(
      { errorRatePct: 100, error5xxPct: 60, error4xxPct: 60, rng },
      5000,
    );
    for (const r of rolls) {
      if (r.httpStatus === undefined) continue;
      const is5xx = r.httpStatus >= 500 && r.httpStatus < 600;
      const is4xx = r.httpStatus >= 400 && r.httpStatus < 500;
      expect(is5xx !== is4xx).toBe(true);
    }
  });

  it('5xx wins the priority chain when both set: ~60% of errors are 5xx', () => {
    const rng = mulberry32(6);
    const rolls = rollErrorBatch(
      { errorRatePct: 100, error5xxPct: 60, error4xxPct: 60, rng },
      5000,
    );
    const errors = rolls.filter((r) => r.isError);
    const fiveXx = errors.filter(
      (r) => r.httpStatus !== undefined && r.httpStatus >= 500,
    ).length;
    expect(fiveXx / errors.length).toBeGreaterThan(0.55);
    expect(fiveXx / errors.length).toBeLessThan(0.65);
  });

  it('errors without any http status pool roll keep statusCodeOtlp=2 and no httpStatus', () => {
    const rng = mulberry32(7);
    const rolls = rollErrorBatch({ errorRatePct: 100, rng }, 500);
    expect(rolls.every((r) => r.isError && r.statusCodeOtlp === 2)).toBe(true);
    expect(rolls.every((r) => r.httpStatus === undefined)).toBe(true);
  });

  it('chosen http statuses come from the documented pools', () => {
    const rng = mulberry32(8);
    const fiveXxPool = new Set([500, 502, 503, 504]);
    const fourXxPool = new Set([400, 401, 403, 404, 408, 422, 429]);
    const rolls = rollErrorBatch(
      { errorRatePct: 100, error5xxPct: 50, error4xxPct: 50, rng },
      2000,
    );
    for (const r of rolls) {
      if (r.httpStatus === undefined) continue;
      expect(fiveXxPool.has(r.httpStatus) || fourXxPool.has(r.httpStatus)).toBe(true);
    }
  });

  it('clamps percentages above 100', () => {
    const rng = mulberry32(9);
    const rolls = rollErrorBatch({ errorRatePct: 200, rng }, 200);
    expect(rolls.every((r) => r.isError)).toBe(true);
  });

  it('throws on negative percentages', () => {
    expect(() => rollErrorDecision({ errorRatePct: -1 })).toThrow();
    expect(() => rollErrorDecision({ errorRatePct: 0, error5xxPct: -5 })).toThrow();
    expect(() => rollErrorDecision({ errorRatePct: 0, error4xxPct: -5 })).toThrow();
  });

  it('throws on NaN', () => {
    expect(() => rollErrorDecision({ errorRatePct: NaN })).toThrow();
  });
});
