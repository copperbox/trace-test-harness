import type { CSSProperties } from 'react';

export const fieldsetStyle: CSSProperties = {
  border: '1px solid #ddd',
  padding: '0.75rem 1rem',
  marginBottom: 12
};

export const rowStyle: CSSProperties = {
  display: 'flex',
  gap: 12,
  marginBottom: 8,
  alignItems: 'flex-start'
};

export const labelStyle: CSSProperties = {
  width: 220,
  fontFamily: 'monospace',
  fontSize: 12,
  color: '#333'
};

export function clampPct(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(100, n));
}
