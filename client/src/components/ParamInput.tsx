import type { ScenarioParam, ServiceRecord } from '../api/types';

type Props = {
  param: ScenarioParam;
  value: unknown;
  services: ServiceRecord[];
  onChange: (value: unknown) => void;
  error?: string;
  disabled?: boolean;
};

export function ParamInput({ param, value, services, onChange, error, disabled }: Props) {
  const inputId = `param-${param.key}`;
  return (
    <div style={{ marginBottom: 8 }}>
      <label htmlFor={inputId} style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem' }}>
        {param.label}
      </label>
      {param.description ? (
        <div style={{ fontSize: '0.75rem', color: '#666', marginBottom: 4 }}>{param.description}</div>
      ) : null}
      {renderControl(param, inputId, value, services, onChange, disabled)}
      {error ? (
        <div role="alert" style={{ color: '#b00020', fontSize: '0.75rem', marginTop: 2 }}>
          {error}
        </div>
      ) : null}
    </div>
  );
}

function renderControl(
  param: ScenarioParam,
  id: string,
  value: unknown,
  services: ServiceRecord[],
  onChange: (v: unknown) => void,
  disabled?: boolean
) {
  switch (param.kind) {
    case 'serviceId':
      return (
        <select
          id={id}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        >
          <option value="">-- select service --</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      );
    case 'number':
      return (
        <input
          id={id}
          type="number"
          value={value === undefined || value === null ? '' : String(value)}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === '') {
              onChange(undefined);
              return;
            }
            const n = Number(raw);
            onChange(Number.isNaN(n) ? raw : n);
          }}
          disabled={disabled}
        />
      );
    case 'boolean':
      return (
        <input
          id={id}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          disabled={disabled}
        />
      );
    case 'string':
    default:
      return (
        <input
          id={id}
          type="text"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        />
      );
  }
}
