import { useMemo, useState } from 'react';
import type { ScenarioSummary, ServiceRecord } from '../api/types';
import { ParamInput } from './ParamInput';

type Props = {
  scenario: ScenarioSummary;
  services: ServiceRecord[];
  onRun: (params: Record<string, unknown>) => Promise<void>;
  busy?: boolean;
};

function initialValues(scenario: ScenarioSummary): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of scenario.params) {
    out[p.key] = p.default;
  }
  return out;
}

export function ScenarioCard({ scenario, services, onRun, busy }: Props) {
  const [values, setValues] = useState<Record<string, unknown>>(() => initialValues(scenario));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [runError, setRunError] = useState<string | null>(null);

  const validate = useMemo(
    () => () => {
      const errs: Record<string, string> = {};
      for (const p of scenario.params) {
        const v = values[p.key];
        if (p.kind === 'serviceId' && (!v || typeof v !== 'string')) {
          errs[p.key] = 'Select a service';
        }
        if (p.kind === 'number' && v !== undefined && typeof v !== 'number') {
          errs[p.key] = 'Must be a number';
        }
      }
      return errs;
    },
    [scenario.params, values]
  );

  async function handleRun() {
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setRunError(null);
    try {
      await onRun(values);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'run failed');
    }
  }

  return (
    <div
      style={{
        border: '1px solid #ddd',
        borderRadius: 6,
        padding: '0.9rem',
        marginBottom: '0.75rem',
        background: '#fff'
      }}
      data-testid={`scenario-card-${scenario.key}`}
    >
      <h3 style={{ margin: '0 0 4px' }}>{scenario.name}</h3>
      <div style={{ color: '#555', fontSize: '0.85rem', marginBottom: 10 }}>{scenario.description}</div>
      {scenario.params.map((p) => (
        <ParamInput
          key={p.key}
          param={p}
          value={values[p.key]}
          services={services}
          onChange={(v) => {
            setValues((curr) => ({ ...curr, [p.key]: v }));
            if (errors[p.key]) setErrors((curr) => ({ ...curr, [p.key]: '' }));
          }}
          error={errors[p.key]}
          disabled={busy}
        />
      ))}
      <button type="button" onClick={() => void handleRun()} disabled={busy}>
        Run
      </button>
      {runError ? (
        <div role="alert" style={{ color: '#b00020', fontSize: '0.85rem', marginTop: 6 }}>
          {runError}
        </div>
      ) : null}
    </div>
  );
}
