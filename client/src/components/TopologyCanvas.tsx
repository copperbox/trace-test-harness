import { useMemo } from 'react';
import ReactFlow, {
  Background,
  Controls,
  type Edge,
  type Node,
  type Connection,
  type OnEdgesChange,
  type OnNodesChange,
  type OnSelectionChangeParams
} from 'reactflow';
import 'reactflow/dist/style.css';
import ServiceNode, { ExternalSinkNode } from './ServiceNode';

export type TopologyCanvasProps = {
  nodes: Node[];
  edges: Edge[];
  onNodesChange: OnNodesChange;
  onEdgesChange: OnEdgesChange;
  onConnect: (connection: Connection) => void;
  onSelectionChange?: (params: OnSelectionChangeParams) => void;
};

/**
 * Pure presentational react-flow wrapper. No data fetching here.
 */
export default function TopologyCanvas({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onSelectionChange
}: TopologyCanvasProps) {
  const nodeTypes = useMemo(
    () => ({ service: ServiceNode, externalSink: ExternalSinkNode }),
    []
  );

  return (
    <div style={{ width: '100%', height: '70vh', border: '1px solid #ddd', borderRadius: 6 }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onSelectionChange={onSelectionChange}
        fitView
      >
        <Background />
        <Controls />
      </ReactFlow>
    </div>
  );
}
