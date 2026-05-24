import type { SpanKind, SpanKindWeights } from '../api/types';

const KINDS: SpanKind[] = ['SERVER', 'CLIENT', 'PRODUCER', 'CONSUMER', 'INTERNAL'];

const EPSILON = 1e-9;

export function rebalance(
  weights: SpanKindWeights,
  changed: SpanKind,
  nextValue: number
): SpanKindWeights {
  const clamped = Math.max(0, Math.min(1, nextValue));
  const others = KINDS.filter((k) => k !== changed);
  const otherSum = others.reduce((acc, k) => acc + weights[k], 0);
  const remaining = 1 - clamped;

  const next: SpanKindWeights = { ...weights, [changed]: clamped };

  if (otherSum <= EPSILON) {
    // All others are 0 — distribute remaining evenly if changed < 1; else zero them.
    const each = others.length > 0 ? remaining / others.length : 0;
    for (const k of others) next[k] = each;
  } else {
    const scale = remaining / otherSum;
    for (const k of others) next[k] = weights[k] * scale;
  }
  return next;
}

export default function SpanKindsEditor({
  value,
  onChange,
  disabled
}: {
  value: SpanKindWeights;
  onChange: (next: SpanKindWeights) => void;
  disabled?: boolean;
}) {
  const sum = KINDS.reduce((acc, k) => acc + value[k], 0);

  return (
    <div>
      {KINDS.map((kind) => (
        <div key={kind} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <label htmlFor={`span-kind-${kind}`} style={{ width: 90, fontSize: 13 }}>
            {kind}
          </label>
          <input
            id={`span-kind-${kind}`}
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={value[kind]}
            disabled={disabled}
            onChange={(e) => onChange(rebalance(value, kind, Number(e.target.value)))}
            style={{ flex: 1 }}
            aria-label={`${kind} weight`}
          />
          <span style={{ width: 50, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {(value[kind] * 100).toFixed(0)}%
          </span>
        </div>
      ))}
      <div style={{ fontSize: 11, color: '#666' }}>sum: {sum.toFixed(3)}</div>
    </div>
  );
}
