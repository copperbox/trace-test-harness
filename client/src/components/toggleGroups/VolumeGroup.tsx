import type { ToggleState } from '../../api/types';
import { fieldsetStyle, labelStyle, rowStyle } from './shared';

const MIN_SPANS = 1;
const MAX_SPANS = 10000;
const MIN_EMIT = 100;

export default function VolumeGroup({
  value,
  onChange,
  emitIntervalMs,
  onEmitIntervalChange,
  disabled
}: {
  value: ToggleState;
  onChange: (patch: Partial<ToggleState>) => void;
  emitIntervalMs: number;
  onEmitIntervalChange: (ms: number) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset style={fieldsetStyle}>
      <legend><strong>Volume / rate</strong></legend>

      <div style={rowStyle}>
        <span style={labelStyle}>emit_interval_ms</span>
        <input
          type="number"
          min={MIN_EMIT}
          value={emitIntervalMs}
          disabled={disabled}
          onChange={(e) => {
            const n = Number(e.target.value);
            onEmitIntervalChange(Number.isFinite(n) ? Math.max(MIN_EMIT, n) : MIN_EMIT);
          }}
          aria-label="emit_interval_ms"
          style={{ width: 100 }}
        />
        <span style={{ fontSize: 12, color: '#888' }}>(service-level, min {MIN_EMIT})</span>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>spans_per_emit</span>
        <input
          type="number"
          min={MIN_SPANS}
          max={MAX_SPANS}
          value={value.spans_per_emit}
          disabled={disabled}
          onChange={(e) => {
            const n = Number(e.target.value);
            const clamped = Math.max(MIN_SPANS, Math.min(MAX_SPANS, Number.isFinite(n) ? n : MIN_SPANS));
            onChange({ spans_per_emit: clamped });
          }}
          aria-label="spans_per_emit"
          style={{ width: 100 }}
        />
        <span style={{ fontSize: 12, color: '#888' }}>(1–{MAX_SPANS})</span>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>force_rate_limit</span>
        <label>
          <input
            type="checkbox"
            checked={value.force_rate_limit}
            disabled={disabled}
            onChange={(e) => onChange({ force_rate_limit: e.target.checked })}
          />
        </label>
      </div>
    </fieldset>
  );
}
