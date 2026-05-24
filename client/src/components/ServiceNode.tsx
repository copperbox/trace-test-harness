import { Link } from 'react-router-dom';
import { Handle, Position } from 'reactflow';
import type { NodeProps } from 'reactflow';

export type ServiceNodeData = {
  name: string;
  teamName: string;
  teamColor: string;
  isRunning: boolean;
};

/**
 * Custom react-flow node for a service. Shows team color/badge + name +
 * running indicator dot. No tier label (per plan §3.5).
 */
export default function ServiceNode({ id, data }: NodeProps<ServiceNodeData>) {
  return (
    <div
      style={{
        background: '#fff',
        border: '1px solid #ccc',
        borderRadius: 6,
        padding: '8px 12px',
        minWidth: 140,
        boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
        fontFamily: 'system-ui, sans-serif',
        fontSize: 13
      }}
    >
      <Handle type="target" position={Position.Left} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span
          aria-label={`team ${data.teamName}`}
          style={{
            display: 'inline-block',
            width: 10,
            height: 10,
            borderRadius: '50%',
            background: data.teamColor,
            flex: '0 0 auto'
          }}
        />
        <Link
          to={`/services/${id}`}
          style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', color: '#0366d6', textDecoration: 'none' }}
          onClick={(e) => e.stopPropagation()}
        >
          {data.name}
        </Link>
        <span
          aria-label={data.isRunning ? 'running' : 'stopped'}
          title={data.isRunning ? 'running' : 'stopped'}
          style={{
            marginLeft: 'auto',
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: data.isRunning ? '#2da44e' : '#999',
            flex: '0 0 auto'
          }}
        />
      </div>
      <div style={{ fontSize: 11, color: '#666', marginTop: 2 }}>{data.teamName}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

export type ExternalNodeData = {
  label: string;
};

/** Sink for drawing edges to brand new external targets. */
export function ExternalSinkNode({ data }: NodeProps<ExternalNodeData>) {
  return (
    <div
      style={{
        background: '#f6f8fa',
        border: '1px dashed #aaa',
        borderRadius: 6,
        padding: '8px 12px',
        minWidth: 140,
        color: '#555',
        fontFamily: 'system-ui, sans-serif',
        fontSize: 13,
        textAlign: 'center'
      }}
    >
      <Handle type="target" position={Position.Left} />
      {data.label}
    </div>
  );
}
