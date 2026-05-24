import type { DependencyRecord, HealthState, ToggleState } from '../../api/types';

const STATES: HealthState[] = ['ok', 'warn', 'critical', 'down'];

export default function HealthGroup({
  value,
  onChange,
  deps,
  disabled
}: {
  value: ToggleState;
  onChange: (patch: Partial<ToggleState>) => void;
  deps: DependencyRecord[];
  disabled?: boolean;
}) {
  function toggleSkipped(id: string, checked: boolean) {
    const set = new Set(value.skipped_deps);
    if (checked) set.add(id);
    else set.delete(id);
    onChange({ skipped_deps: Array.from(set) });
  }

  return (
    <fieldset style={fieldsetStyle}>
      <legend><strong>Health & state</strong></legend>

      <div style={rowStyle}>
        <span style={labelStyle}>health_state</span>
        <div role="radiogroup" aria-label="health_state">
          {STATES.map((s) => (
            <label key={s} style={{ marginRight: 12, fontSize: 13 }}>
              <input
                type="radio"
                name="health_state"
                value={s}
                checked={value.health_state === s}
                disabled={disabled}
                onChange={() => onChange({ health_state: s })}
              />{' '}
              {s}
            </label>
          ))}
        </div>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>circuit_breaker_force_open</span>
        <label>
          <input
            type="checkbox"
            checked={value.circuit_breaker_force_open}
            disabled={disabled}
            onChange={(e) => onChange({ circuit_breaker_force_open: e.target.checked })}
          />
        </label>
      </div>

      <div style={rowStyle}>
        <span style={labelStyle}>skipped_deps</span>
        <div>
          {deps.length === 0 ? (
            <span style={{ fontSize: 12, color: '#888' }}>No outgoing dependencies.</span>
          ) : null}
          {deps.map((d) => {
            const label = d.toServiceId ?? d.externalName ?? d.id;
            return (
              <label key={d.id} style={{ display: 'block', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={value.skipped_deps.includes(d.id)}
                  disabled={disabled}
                  onChange={(e) => toggleSkipped(d.id, e.target.checked)}
                />{' '}
                {label} <span style={{ color: '#888' }}>({d.depType})</span>
              </label>
            );
          })}
        </div>
      </div>
    </fieldset>
  );
}

const fieldsetStyle = { border: '1px solid #ddd', padding: '0.75rem 1rem', marginBottom: 12 } as const;
const rowStyle = { display: 'flex', gap: 12, marginBottom: 8, alignItems: 'flex-start' } as const;
const labelStyle = { width: 220, fontFamily: 'monospace', fontSize: 12, color: '#333' } as const;
