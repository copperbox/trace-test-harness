import type { ToggleState } from '../../api/types';
import { clampPct, fieldsetStyle, labelStyle, rowStyle } from './shared';

type Field = 'error_rate_pct' | 'error_5xx_pct' | 'error_4xx_pct';

const FIELDS: Field[] = ['error_rate_pct', 'error_5xx_pct', 'error_4xx_pct'];

export default function ErrorsGroup({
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
      <legend><strong>Errors</strong></legend>
      {FIELDS.map((f) => (
        <div key={f} style={rowStyle}>
          <span style={labelStyle}>{f}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={value[f]}
            disabled={disabled}
            onChange={(e) => onChange({ [f]: clampPct(Number(e.target.value)) } as Partial<ToggleState>)}
            aria-label={`${f} slider`}
            style={{ flex: 1 }}
          />
          <input
            type="number"
            min={0}
            max={100}
            value={value[f]}
            disabled={disabled}
            onChange={(e) => onChange({ [f]: clampPct(Number(e.target.value)) } as Partial<ToggleState>)}
            aria-label={f}
            style={{ width: 70 }}
          />
        </div>
      ))}
    </fieldset>
  );
}
