import type { CSSProperties } from 'react';

type Props = {
  code: number | string;
  label?: string;
};

function colorFor(code: number): { bg: string; fg: string } {
  if (code === 0) return { bg: '#e0e0e0', fg: '#333' };
  if (code >= 200 && code < 300) return { bg: '#d6f4d6', fg: '#1a5e1a' };
  if (code >= 400 && code < 500) return { bg: '#fff0c2', fg: '#7a5a00' };
  if (code >= 500) return { bg: '#f5d6d6', fg: '#7a1a1a' };
  return { bg: '#e0e0e0', fg: '#333' };
}

export function StatusBadge({ code, label }: Props) {
  const numeric = typeof code === 'number' ? code : Number(code);
  const display = label ?? String(code);
  const isStringStatus = typeof code === 'string' && Number.isNaN(numeric);
  const palette = isStringStatus ? stringPalette(code as string) : colorFor(numeric);
  const style: CSSProperties = {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: 10,
    fontSize: '0.75rem',
    fontWeight: 600,
    background: palette.bg,
    color: palette.fg
  };
  return <span style={style}>{display}</span>;
}

function stringPalette(status: string): { bg: string; fg: string } {
  switch (status) {
    case 'completed':
      return { bg: '#d6f4d6', fg: '#1a5e1a' };
    case 'running':
      return { bg: '#cfe6ff', fg: '#0b4a86' };
    case 'aborted':
      return { bg: '#fff0c2', fg: '#7a5a00' };
    case 'failed':
      return { bg: '#f5d6d6', fg: '#7a1a1a' };
    default:
      return { bg: '#e0e0e0', fg: '#333' };
  }
}
