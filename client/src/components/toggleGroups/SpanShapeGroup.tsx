import type { AttributeGroup, ToggleState } from '../../api/types';
import SpanKindsEditor from '../SpanKindsEditor';
import { fieldsetStyle, labelStyle, rowStyle } from './shared';

const ATTR_GROUPS: AttributeGroup[] = ['http', 'db', 'messaging', 'rpc', 'custom'];

export default function SpanShapeGroup({
  value,
  onChange,
  disabled
}: {
  value: ToggleState;
  onChange: (patch: Partial<ToggleState>) => void;
  disabled?: boolean;
}) {
  function toggleAttr(g: AttributeGroup, checked: boolean) {
    const set = new Set(value.attribute_groups);
    if (checked) set.add(g);
    else set.delete(g);
    onChange({ attribute_groups: Array.from(set) });
  }

  return (
    <fieldset style={fieldsetStyle}>
      <legend><strong>Span shape</strong></legend>

      <div style={rowStyle}>
        <span style={labelStyle}>span_kinds</span>
        <div style={{ flex: 1 }}>
          <SpanKindsEditor
            value={value.span_kinds}
            onChange={(next) => onChange({ span_kinds: next })}
            disabled={disabled}
          />
        </div>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>attribute_groups</span>
        <div>
          {ATTR_GROUPS.map((g) => (
            <label key={g} style={{ marginRight: 12, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={value.attribute_groups.includes(g)}
                disabled={disabled}
                onChange={(e) => toggleAttr(g, e.target.checked)}
              />{' '}
              {g}
            </label>
          ))}
        </div>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>structured_attrs</span>
        <label>
          <input
            type="checkbox"
            checked={value.structured_attrs}
            disabled={disabled}
            onChange={(e) => onChange({ structured_attrs: e.target.checked })}
          />
        </label>
      </div>
    </fieldset>
  );
}
