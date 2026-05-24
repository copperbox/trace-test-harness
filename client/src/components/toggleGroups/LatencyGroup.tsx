import type { LatencyProfile, LatencyUnit, ToggleState } from '../../api/types';
import { fieldsetStyle, labelStyle, rowStyle } from './shared';

const PROFILES: LatencyProfile[] = ['baseline', 'p95_spike', 'p99_spike', 'sustained_high', 'recovery'];
const UNITS: LatencyUnit[] = ['ms', 's'];

export default function LatencyGroup({
  value,
  onChange,
  disabled
}: {
  value: ToggleState;
  onChange: (patch: Partial<ToggleState>) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset style={fieldsetStyle}>
      <legend><strong>Latency</strong></legend>

      <div style={rowStyle}>
        <span style={labelStyle}>latency_profile</span>
        <div role="radiogroup" aria-label="latency_profile">
          {PROFILES.map((p) => (
            <label key={p} style={{ marginRight: 12, fontSize: 13 }}>
              <input
                type="radio"
                name="latency_profile"
                value={p}
                checked={value.latency_profile === p}
                disabled={disabled}
                onChange={() => onChange({ latency_profile: p })}
              />{' '}
              {p}
            </label>
          ))}
        </div>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>latency_unit</span>
        <div role="radiogroup" aria-label="latency_unit">
          {UNITS.map((u) => (
            <label key={u} style={{ marginRight: 12, fontSize: 13 }}>
              <input
                type="radio"
                name="latency_unit"
                value={u}
                checked={value.latency_unit === u}
                disabled={disabled}
                onChange={() => onChange({ latency_unit: u })}
              />{' '}
              {u}
            </label>
          ))}
        </div>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>histogram_enabled</span>
        <label>
          <input
            type="checkbox"
            checked={value.histogram_enabled}
            disabled={disabled}
            onChange={(e) => onChange({ histogram_enabled: e.target.checked })}
          />
        </label>
      </div>
    </fieldset>
  );
}
