// Pure error-decision dice. errorRatePct gates whether a span is an error;
// error_5xx_pct / error_4xx_pct are subsets *of errors* (per PLAN §4),
// not of total spans. 5xx wins when both rolls would otherwise fire.

export interface ErrorInput {
  errorRatePct: number;
  error5xxPct?: number;
  error4xxPct?: number;
  rng?: () => number;
}

export interface ErrorDecision {
  isError: boolean;
  httpStatus?: number;
  statusCodeOtlp: 0 | 2;
}

const HTTP_5XX_POOL: readonly number[] = [500, 502, 503, 504];
const HTTP_4XX_POOL: readonly number[] = [400, 401, 403, 404, 408, 422, 429];

function validateAndClamp(name: string, v: number | undefined): number {
  if (v === undefined) return 0;
  if (Number.isNaN(v)) throw new Error(`${name} is NaN`);
  if (v < 0) throw new Error(`${name} must be >= 0, got ${v}`);
  if (v > 100) return 100;
  return v;
}

function pick(rng: () => number, pool: readonly number[]): number {
  const i = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  return pool[i];
}

export function rollErrorDecision(input: ErrorInput): ErrorDecision {
  const rng = input.rng ?? Math.random;
  const errorRate = validateAndClamp('errorRatePct', input.errorRatePct);
  const pct5xx = validateAndClamp('error5xxPct', input.error5xxPct);
  const pct4xx = validateAndClamp('error4xxPct', input.error4xxPct);

  const isError = rng() < errorRate / 100;
  if (!isError) return { isError: false, statusCodeOtlp: 0 };

  // 5xx wins the priority chain — roll it first; only roll 4xx if 5xx loses.
  if (rng() < pct5xx / 100) {
    return { isError: true, httpStatus: pick(rng, HTTP_5XX_POOL), statusCodeOtlp: 2 };
  }
  if (rng() < pct4xx / 100) {
    return { isError: true, httpStatus: pick(rng, HTTP_4XX_POOL), statusCodeOtlp: 2 };
  }
  return { isError: true, statusCodeOtlp: 2 };
}

export function rollErrorBatch(input: ErrorInput, n: number): ErrorDecision[] {
  const rng = input.rng ?? Math.random;
  const shared: ErrorInput = { ...input, rng };
  const out: ErrorDecision[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = rollErrorDecision(shared);
  return out;
}
