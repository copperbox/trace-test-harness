// Pure latency-sample generators consumed by the emitter engine.
// All values are in milliseconds; convertUnit() handles the wire-format unit.

export type LatencyProfile =
  | 'baseline'
  | 'p95_spike'
  | 'p99_spike'
  | 'sustained_high'
  | 'recovery';

export type LatencyUnit = 'ms' | 's';

export interface ProfileInput {
  profile: LatencyProfile;
  tickIndex: number;
  baselineMs?: number;
  rng?: () => number;
}

const DEFAULT_BASELINE_MS = 50;
const BASELINE_STDEV_MS = 15;
const SUSTAINED_MULT_MIN = 3;
const SUSTAINED_MULT_MAX = 5;
const RECOVERY_DECAY_TAU = 20;
const RECOVERY_CUTOFF_TICKS = 60;

const DEFAULT_BOUNDS_MS: readonly number[] = [
  1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000,
];

function rngOr(rng?: () => number): () => number {
  return rng ?? Math.random;
}

function clampMin1(x: number): number {
  return x < 1 ? 1 : x;
}

// Box-Muller: sqrt(-2 ln u1) * cos(2 pi u2). u1 must be > 0.
function gaussian(rng: () => number, mean: number, stdev: number): number {
  let u1 = rng();
  if (u1 <= 0) u1 = Number.MIN_VALUE;
  const u2 = rng();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + stdev * z;
}

function uniform(rng: () => number, lo: number, hi: number): number {
  return lo + (hi - lo) * rng();
}

export function sampleLatencyMs(input: ProfileInput): number {
  const rng = rngOr(input.rng);
  const baseline = input.baselineMs ?? DEFAULT_BASELINE_MS;

  switch (input.profile) {
    case 'baseline': {
      return clampMin1(gaussian(rng, baseline, BASELINE_STDEV_MS));
    }
    case 'p95_spike': {
      const base = clampMin1(gaussian(rng, baseline, BASELINE_STDEV_MS));
      if (rng() < 0.05) {
        return clampMin1(base * uniform(rng, 5, 10));
      }
      return base;
    }
    case 'p99_spike': {
      const base = clampMin1(gaussian(rng, baseline, BASELINE_STDEV_MS));
      if (rng() < 0.01) {
        return clampMin1(base * uniform(rng, 20, 50));
      }
      return base;
    }
    case 'sustained_high': {
      const mult = uniform(rng, SUSTAINED_MULT_MIN, SUSTAINED_MULT_MAX);
      return clampMin1(baseline * mult + gaussian(rng, 0, BASELINE_STDEV_MS));
    }
    case 'recovery': {
      if (input.tickIndex >= RECOVERY_CUTOFF_TICKS) {
        return clampMin1(gaussian(rng, baseline, BASELINE_STDEV_MS));
      }
      const sustained = baseline * ((SUSTAINED_MULT_MIN + SUSTAINED_MULT_MAX) / 2);
      const decayed =
        baseline + (sustained - baseline) * Math.exp(-input.tickIndex / RECOVERY_DECAY_TAU);
      return clampMin1(decayed + gaussian(rng, 0, BASELINE_STDEV_MS));
    }
  }
}

export function sampleLatencyBatch(input: ProfileInput, n: number): number[] {
  const rng = rngOr(input.rng);
  const shared: ProfileInput = { ...input, rng };
  const out: number[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = sampleLatencyMs(shared);
  return out;
}

export interface HistogramShape {
  count: number;
  sum: number;
  bounds: number[];
  bucketCounts: number[];
  min: number;
  max: number;
}

// OTLP convention: bucketCounts[i] = count of samples where bounds[i-1] < x <= bounds[i].
// bounds[-1] is -Inf; the final bucket (index bounds.length) counts samples > last bound.
export function histogramFromSamples(
  samples: number[],
  boundsMs: readonly number[] = DEFAULT_BOUNDS_MS,
): HistogramShape {
  const bounds = [...boundsMs];
  const bucketCounts = new Array(bounds.length + 1).fill(0);
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;

  for (const s of samples) {
    sum += s;
    if (s < min) min = s;
    if (s > max) max = s;
    let placed = false;
    for (let i = 0; i < bounds.length; i++) {
      if (s <= bounds[i]) {
        bucketCounts[i]++;
        placed = true;
        break;
      }
    }
    if (!placed) bucketCounts[bounds.length]++;
  }

  if (samples.length === 0) {
    min = 0;
    max = 0;
  }

  return { count: samples.length, sum, bounds, bucketCounts, min, max };
}

export function convertUnit(ms: number, unit: LatencyUnit): number {
  return unit === 's' ? ms / 1000 : ms;
}
