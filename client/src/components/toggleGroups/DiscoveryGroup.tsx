import type { ToggleState } from '../../api/types';
import { fieldsetStyle, labelStyle, rowStyle } from './shared';

export default function DiscoveryGroup({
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
      <legend><strong>Discovery</strong></legend>

      <div style={rowStyle}>
        <span style={labelStyle}>unknown_service_name</span>
        <label>
          <input
            type="checkbox"
            checked={value.unknown_service_name}
            disabled={disabled}
            onChange={(e) => onChange({ unknown_service_name: e.target.checked })}
          />
        </label>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>new_external_dep</span>
        <label>
          <input
            type="checkbox"
            checked={value.new_external_dep}
            disabled={disabled}
            onChange={(e) => onChange({ new_external_dep: e.target.checked })}
          />
        </label>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>dep_name_for_match</span>
        <input
          type="text"
          value={value.dep_name_for_match ?? ''}
          disabled={disabled}
          onChange={(e) => onChange({ dep_name_for_match: e.target.value === '' ? null : e.target.value })}
          placeholder="(unset)"
          aria-label="dep_name_for_match"
          style={{ flex: 1, maxWidth: 320 }}
        />
      </div>
    </fieldset>
  );
}
