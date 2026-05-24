import { useMemo } from 'react';

export type KvEntry = { key: string; value: string };

export default function KvListEditor({
  value,
  onChange,
  keyLabel = 'Key',
  valueLabel = 'Value',
  disabled
}: {
  value: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  keyLabel?: string;
  valueLabel?: string;
  disabled?: boolean;
}) {
  // Stable ordered entries for editing. We allow blank keys in-flight; only
  // non-blank keys get serialized back into the map on each change.
  const entries: KvEntry[] = useMemo(
    () => Object.entries(value).map(([k, v]) => ({ key: k, value: v })),
    [value]
  );

  function commit(next: KvEntry[]) {
    const out: Record<string, string> = {};
    for (const e of next) {
      if (e.key.trim() === '') continue;
      out[e.key] = e.value;
    }
    onChange(out);
  }

  function updateAt(idx: number, patch: Partial<KvEntry>) {
    const next = entries.map((e, i) => (i === idx ? { ...e, ...patch } : e));
    commit(next);
  }

  function removeAt(idx: number) {
    commit(entries.filter((_, i) => i !== idx));
  }

  function addRow() {
    // Tentative empty row — committed only when user types a key.
    // We can't store blank rows in the parent record (dedup) so render an
    // extra blank row locally via a sentinel index.
    commit([...entries, { key: '__new__' + Date.now(), value: '' }]);
  }

  return (
    <div>
      {entries.length === 0 ? (
        <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>No entries.</div>
      ) : null}
      {entries.map((e, idx) => (
        <div key={idx} style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
          <input
            aria-label={`${keyLabel} ${idx}`}
            placeholder={keyLabel}
            value={e.key}
            onChange={(ev) => updateAt(idx, { key: ev.target.value })}
            disabled={disabled}
            style={{ flex: 1 }}
          />
          <input
            aria-label={`${valueLabel} ${idx}`}
            placeholder={valueLabel}
            value={e.value}
            onChange={(ev) => updateAt(idx, { value: ev.target.value })}
            disabled={disabled}
            style={{ flex: 1 }}
          />
          <button type="button" onClick={() => removeAt(idx)} disabled={disabled}>
            Remove
          </button>
        </div>
      ))}
      <button type="button" onClick={addRow} disabled={disabled}>
        Add row
      </button>
    </div>
  );
}
