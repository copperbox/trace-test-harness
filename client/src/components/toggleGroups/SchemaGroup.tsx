import type { ToggleState } from '../../api/types';
import KvListEditor from '../KvListEditor';
import { fieldsetStyle, labelStyle, rowStyle } from './shared';

export default function SchemaGroup({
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
      <legend><strong>Schema / mapping</strong></legend>

      <div style={rowStyle}>
        <span style={labelStyle}>custom_metric_names</span>
        <div style={{ flex: 1 }}>
          <KvListEditor
            value={value.custom_metric_names}
            onChange={(next) => onChange({ custom_metric_names: next })}
            keyLabel="original"
            valueLabel="renamed"
            disabled={disabled}
          />
        </div>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>partial_push</span>
        <label>
          <input
            type="checkbox"
            checked={value.partial_push}
            disabled={disabled}
            onChange={(e) => onChange({ partial_push: e.target.checked })}
          />
        </label>
      </div>
    </fieldset>
  );
}
