import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  EdgeLabelRenderer,
  getBezierPath,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useUpdateNodeInternals,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeHandle,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Menu, useComputedColorScheme } from '@mantine/core';
import { Button } from '../../../ui';
import {
  NODE_HEIGHT,
  NODE_WIDTH,
  tidyLayout,
  type Position as CanvasPosition,
} from '../compositionLayout';
import {
  outputRefKey,
  type CompositionOutputRef,
  type PublishedCompositionOutput,
} from '../compositionRouting';
import {
  compositionInstanceLabel,
  compositionNodeLabels,
  mixerPortLabels,
  type CompositionInspectorTarget,
  type CompositionNodeId,
  type CompositionNodeInstance,
  type NodeRouteStates,
} from '../compositionWorkspace';
import { nodePorts } from '../runtime/nodePorts';
import {
  categoryOfInlet,
  categoryOfNode,
  categoryOfPacket,
  signalCategoryColor,
  type SignalCategory,
} from '../signalCategories';
import { signalTypeRegistry } from '../signalTypes';
import { FlowCell, MAX_VISIBLE_PORTS, type FlowCellPort } from './FlowCell';
import classes from './CompositionCanvas.module.css';

interface CompositionCanvasProps {
  activeInstanceId: string | null;
  selected: CompositionInspectorTarget;
  instances: CompositionNodeInstance[];
  routes: NodeRouteStates;
  outputs: PublishedCompositionOutput[];
  onSelectNode(instanceId: string): void;
  onSelectRoute(instanceId: string, port: string): void;
  onSelectCanvas(): void;
  onMoveNodes(positions: Record<string, CanvasPosition>): void;
  onTidy(positions: Record<string, CanvasPosition>): void;
  /** Without a position the node takes the first free slot; a position is in canvas coordinates. */
  onAddNode(nodeId: CompositionNodeId, position?: CanvasPosition): void;
}

interface RouteDescriptor {
  id: string;
  receiver: CompositionNodeInstance;
  port: string;
  binding: CompositionOutputRef;
  output?: PublishedCompositionOutput;
  source?: CompositionNodeInstance;
  bypassed: boolean;
  summary: string;
  identity: boolean;
}

interface PortLabel {
  id: string;
  label: string;
  shortLabel?: string;
}

// Labels by port id; which ports a node has comes from the node registry's port table.
const portLabels: Record<string, Omit<PortLabel, 'id'>> = {
  rhythm: { label: 'Rhythm' },
  pitches: { label: 'Pitch' },
  a: { label: 'A' },
  b: { label: 'B' },
  sequence: { label: 'Sequence' },
  axis: { label: 'Axis' },
};

/** A node's inlets: fixed per node, except the mixer, whose channels live in its route state. */
function inletsFor(nodeId: CompositionNodeId, routeState: NodeRouteStates[string] | undefined) {
  if (nodeId === 'mixer') {
    return mixerPortLabels(routeState);
  }
  return nodePorts[nodeId]?.map((port) => ({ id: port.id, ...portLabels[port.id] }));
}

function outputShortLabel(output: PublishedCompositionOutput, index: number) {
  if (output.ref.port === 'resultant') {
    return 'R';
  }
  if (output.ref.port === 'pitches') {
    return 'P';
  }
  if (output.ref.port === 'notes') {
    return 'N';
  }
  if (output.ref.port === 'result') {
    return '=';
  }
  if (output.ref.port.startsWith('generator:')) {
    return `G${index}`;
  }
  return output.ref.port.slice(0, 2).toUpperCase();
}

/**
 * Where each port's cable anchor should sit before the browser has measured the card. Real
 * measurements replace these as soon as they exist; they only keep first paint (and environments
 * that never measure, like tests) drawing cables in about the right place.
 */
function estimateHandles(inlets: FlowCellPort[], outlets: FlowCellPort[]): NodeHandle[] {
  const place = (ports: FlowCellPort[], type: 'source' | 'target'): NodeHandle[] => {
    const overflow = ports.length > MAX_VISIBLE_PORTS;
    const tracks = overflow ? MAX_VISIBLE_PORTS : ports.length;
    return ports.map((port, index) => {
      const track = overflow ? Math.min(index, MAX_VISIBLE_PORTS - 1) : index;
      return {
        id: port.id,
        type,
        position: type === 'target' ? Position.Top : Position.Bottom,
        x: 5 + ((track + 0.5) * (NODE_WIDTH - 10)) / tracks,
        y: type === 'target' ? 0 : NODE_HEIGHT,
        width: 1,
        height: 1,
      };
    });
  };
  return [...place(inlets, 'target'), ...place(outlets, 'source')];
}

type NodeCardData = { cell: Parameters<typeof FlowCell>[0] } & Record<string, unknown>;
type NodeCard = Node<NodeCardData, 'node'>;

function cellHandleSignature(cell: Parameters<typeof FlowCell>[0]): string {
  return `${cell.inlets?.map((port) => port.id).join(',') ?? ''}|${
    cell.outlets?.map((port) => port.id).join(',') ?? ''
  }`;
}

const NodeCardView = memo(function NodeCardView({ id, data }: NodeProps<NodeCard>) {
  const updateNodeInternals = useUpdateNodeInternals();
  const handleSignature = cellHandleSignature(data.cell);
  useLayoutEffect(() => {
    updateNodeInternals(id);
  }, [id, handleSignature, updateNodeInternals]);
  return <FlowCell {...data.cell} />;
});

interface RouteEdgeData extends Record<string, unknown> {
  ariaLabel: string;
  selected: boolean;
  muted: boolean;
  related: boolean;
  badge: string | null;
  category: SignalCategory;
  onSelect(): void;
}
type RouteEdge = Edge<RouteEdgeData, 'route'>;

const RouteEdgeView = memo(function RouteEdgeView({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<RouteEdge>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  if (!data) {
    return null;
  }
  const onKeyDown = (event: KeyboardEvent<SVGPathElement>) => {
    // Enter only: Space always reaches the transport (UI-RULES §3, human 2026-12-01).
    if (event.key === 'Enter') {
      event.preventDefault();
      data.onSelect();
    }
  };
  return (
    <>
      <path
        className={classes.connection}
        style={{ '--category': signalCategoryColor(data.category) } as CSSProperties}
        data-muted={data.muted || undefined}
        data-selected={data.selected || undefined}
        data-related={data.related || undefined}
        d={path}
      />
      <path
        className={classes.connectionHit}
        d={path}
        role="button"
        tabIndex={0}
        aria-label={data.ariaLabel}
        onClick={data.onSelect}
        onKeyDown={onKeyDown}
      >
        <title>{data.ariaLabel}</title>
      </path>
      {data.badge && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className={`${classes.edgeBadge} nodrag nopan`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            onClick={data.onSelect}
          >
            {data.badge}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

const nodeTypes = { node: NodeCardView };
const edgeTypes = { route: RouteEdgeView };

/** Nodes reachable from `start` following connections forward and backward. */
function connectedFlow(start: string, descriptors: RouteDescriptor[]) {
  const reachable = new Set<string>();
  const walk = (from: 'source' | 'receiver') => {
    const frontier = [start];
    const seen = new Set(frontier);
    while (frontier.length) {
      const current = frontier.pop()!;
      descriptors.forEach((descriptor) => {
        const here = from === 'source' ? descriptor.source?.id : descriptor.receiver.id;
        const next = from === 'source' ? descriptor.receiver.id : descriptor.source?.id;
        if (here === current && next && !seen.has(next)) {
          seen.add(next);
          reachable.add(next);
          frontier.push(next);
        }
      });
    }
  };
  walk('source');
  walk('receiver');
  reachable.add(start);
  return reachable;
}

function NodeMenuItems({ onPick }: { onPick(nodeId: CompositionNodeId): void }) {
  return (
    <>
      {(Object.keys(compositionNodeLabels) as CompositionNodeId[]).map((nodeId) => (
        <Menu.Item key={nodeId} onClick={() => onPick(nodeId)}>
          {compositionNodeLabels[nodeId]}
        </Menu.Item>
      ))}
    </>
  );
}

function CanvasBody({
  activeInstanceId,
  selected,
  instances,
  routes,
  outputs,
  onSelectNode,
  onSelectRoute,
  onSelectCanvas,
  onMoveNodes,
  onTidy,
  onAddNode,
}: CompositionCanvasProps) {
  const colorScheme = useComputedColorScheme('light');
  const { fitView, screenToFlowPosition } = useReactFlow();
  // Where a right-click opened the node menu: the screen point for the menu, the canvas point for the card.
  const [contextMenu, setContextMenu] = useState<{
    screen: { x: number; y: number };
    canvas: CanvasPosition;
  } | null>(null);
  // A node placed at a chosen point must stay where it was put, so the re-frame is skipped.
  const keepView = useRef(false);
  const callbacksRef = useRef({ onSelectNode, onSelectRoute });
  callbacksRef.current = { onSelectNode, onSelectRoute };

  const outputsByKey = useMemo(() => {
    const map = new Map<string, PublishedCompositionOutput>();
    for (const output of outputs) {
      map.set(outputRefKey(output.ref), output);
    }
    return map;
  }, [outputs]);

  const descriptors = useMemo<RouteDescriptor[]>(() => {
    const instanceById = new Map(instances.map((instance) => [instance.id, instance]));
    return instances.flatMap((instance) => {
      const routeState = routes[instance.id];
      const ports = inletsFor(instance.nodeId, routeState);
      if (!ports || !routeState) {
        return [];
      }
      return ports.flatMap(({ id: port }) => {
        const binding = routeState[port];
        if (!binding?.source) {
          return [];
        }
        const output = outputsByKey.get(outputRefKey(binding.source));
        const definition = signalTypeRegistry[binding.signalType];
        return [
          {
            id: `${instance.id}:${port}`,
            receiver: instance,
            port,
            binding: binding.source,
            output,
            source: instanceById.get(binding.source.instanceId),
            bypassed: Boolean((binding.treatment as { bypassed?: boolean } | undefined)?.bypassed),
            summary: definition.summary(binding.treatment, output?.packet),
            identity: definition.isIdentity(binding.treatment, output?.packet),
          },
        ];
      });
    });
  }, [instances, routes, outputsByKey]);

  const selectedRoute = useMemo(
    () =>
      selected.kind === 'route'
        ? descriptors.find(
            (descriptor) =>
              descriptor.receiver.id === selected.instanceId && descriptor.port === selected.port
          )
        : undefined,
    [selected, descriptors]
  );
  const flowOfSelectedNode = useMemo(
    () => (selected.kind === 'node' ? connectedFlow(selected.instanceId, descriptors) : undefined),
    [selected, descriptors]
  );

  // Cards: everything FlowCell needs, derived from the same routing state as before.
  const derivedNodes = useMemo<NodeCard[]>(() => {
    const outputsByInstance = new Map<string, PublishedCompositionOutput[]>();
    for (const output of outputs) {
      const list = outputsByInstance.get(output.ref.instanceId);
      if (list) {
        list.push(output);
      } else {
        outputsByInstance.set(output.ref.instanceId, [output]);
      }
    }
    const useCountBySource = new Map<string, number>();
    const incomingByReceiver = new Map<string, RouteDescriptor[]>();
    for (const descriptor of descriptors) {
      useCountBySource.set(
        descriptor.binding.instanceId,
        (useCountBySource.get(descriptor.binding.instanceId) ?? 0) + 1
      );
      const list = incomingByReceiver.get(descriptor.receiver.id);
      if (list) {
        list.push(descriptor);
      } else {
        incomingByReceiver.set(descriptor.receiver.id, [descriptor]);
      }
    }
    return instances.map((instance) => {
      const label = compositionInstanceLabel(instance, instances);
      const selectedNode = selected.kind === 'node' && selected.instanceId === instance.id;
      const instanceOutputs = outputsByInstance.get(instance.id) ?? [];
      const primaryOutput =
        instance.nodeId === 'interference'
          ? instanceOutputs.find((candidate) => candidate.ref.port === 'resultant')
          : instanceOutputs[0];
      const isMixer = instance.nodeId === 'mixer';
      const mixerChannelCount = Object.keys(routes[instance.id] ?? {}).length;
      const subtitle = isMixer
        ? `mix | ${mixerChannelCount} ${mixerChannelCount === 1 ? 'channel' : 'channels'}`
        : primaryOutput
          ? `${primaryOutput.packet.kind} | ${primaryOutput.packet.domain}`
          : instance.nodeId === 'melodicization'
            ? 'events | note'
            : instance.nodeId === 'pitch-list'
              ? 'list | pitch'
              : instance.nodeId === 'arithmetic'
                ? 'list | integer'
                : 'list | duration';
      const useCount = useCountBySource.get(instance.id) ?? 0;
      const participatesInSelectedFlow =
        selectedRoute?.receiver.id === instance.id ||
        selectedRoute?.binding.instanceId === instance.id;
      const incoming = incomingByReceiver.get(instance.id) ?? [];
      // A node producing no output at all is a real problem (red footer bar). A node
      // that produced output but has soft notices — e.g. Zip trimming trailing items — is
      // expected/informational, not an error: it gets a small flag on the card's edge
      // instead of hijacking the footer with alarming text.
      const footerWarnings = primaryOutput?.packet.warnings ?? [];
      // The mixer is a sink: it publishes nothing, so "no output" is its normal state and only
      // an empty mix is a problem.
      const footerError = isMixer ? incoming.length === 0 : !primaryOutput;
      const footerDetail = footerError
        ? 'Connect this node’s required inputs to produce output.'
        : undefined;
      const noticeDetail = footerWarnings.length > 0 ? footerWarnings.join('\n') : undefined;
      const footer = isMixer
        ? incoming.length
          ? `Channels | ${incoming.length}`
          : 'Needs inputs'
        : !primaryOutput
          ? instance.nodeId === 'data-block-source'
            ? 'No data-block'
            : 'Needs inputs'
          : instanceOutputs.length > 1
            ? '' // Multiple valid outputs: no single count is representative.
            : instance.nodeId === 'pitch-list'
              ? `Pitches | ${primaryOutput.packet.items.length}`
              : instance.nodeId === 'arithmetic'
                ? `Result | ${primaryOutput.packet.items.length}`
                : instance.nodeId === 'fractioning' ||
                    instance.nodeId === 'rhythm-list' ||
                    instance.nodeId === 'rhythm-edit'
                  ? `Durations | ${primaryOutput.packet.items.length}`
                  : instance.nodeId === 'data-block-source'
                    ? `${primaryOutput.packet.kind} | ${primaryOutput.packet.items.length}`
                    : `Notes | ${primaryOutput.packet.items.length}`;
      const inlets: FlowCellPort[] = (inletsFor(instance.nodeId, routes[instance.id]) ?? []).map(
        ({ id: port, label: portName, shortLabel }) => {
          const descriptor = incoming.find((candidate) => candidate.port === port);
          if (!descriptor) {
            return {
              id: port,
              label: `${portName} input | unconnected`,
              shortLabel: shortLabel ?? portName[0],
              ariaLabel: `${portName} input | unconnected`,
              unavailable: true,
              category: categoryOfInlet(instance.nodeId, port),
            };
          }
          return {
            id: port,
            label: `${descriptor.output?.label ?? 'Missing source'} → ${label}${
              descriptor.identity ? '' : ` | ${descriptor.summary}`
            }`,
            shortLabel: shortLabel ?? portName[0],
            ariaLabel: descriptor.identity
              ? `Inspect ${portName.toLowerCase()} inlet`
              : `Adjust ${portName.toLowerCase()} route: ${descriptor.summary}`,
            modified: !descriptor.identity,
            selected:
              selected.kind === 'route' &&
              selected.instanceId === instance.id &&
              selected.port === descriptor.port,
            bypassed: descriptor.bypassed,
            unavailable: !descriptor.output,
            category: categoryOfInlet(instance.nodeId, port),
            onClick: () =>
              callbacksRef.current.onSelectRoute(descriptor.receiver.id, descriptor.port),
          };
        }
      );
      const outlets: FlowCellPort[] = instanceOutputs.map((candidate, index) => ({
        id: outputRefKey(candidate.ref),
        label: `${candidate.label} | ${candidate.packet.items.length} items${
          useCount ? ` | ${useCount} downstream ${useCount === 1 ? 'use' : 'uses'}` : ''
        }`,
        shortLabel: outputShortLabel(candidate, index),
        ariaLabel: `Inspect outlet ${candidate.label}`,
        category: categoryOfPacket(candidate.packet),
        selected:
          selectedRoute?.binding.instanceId === instance.id &&
          selectedRoute.binding.port === candidate.ref.port,
        onClick: () => callbacksRef.current.onSelectNode(instance.id),
      }));

      return {
        id: instance.id,
        type: 'node',
        position: { x: instance.x, y: instance.y },
        initialWidth: NODE_WIDTH,
        initialHeight: NODE_HEIGHT,
        handles: estimateHandles(inlets, outlets),
        data: {
          cell: {
            title: label,
            category: categoryOfNode(instance.nodeId),
            subtitle,
            footer,
            footerDetail,
            footerError,
            noticeDetail,
            inlets,
            outlets,
            instanceId: instance.id,
            active: activeInstanceId === instance.id,
            selected: selectedNode,
            flowActive: participatesInSelectedFlow,
            onSelect: () => callbacksRef.current.onSelectNode(instance.id),
          },
        },
      };
    });
  }, [instances, routes, outputs, selected, activeInstanceId, descriptors, selectedRoute]);

  // React Flow needs to own each node's measured size and drag state between renders, so the nodes
  // live in local state and are re-synced from the derived cards whenever routing state changes.
  const [nodes, setNodes] = useState<NodeCard[]>(derivedNodes);
  useEffect(() => {
    setNodes((previous) => {
      const byId = new Map(previous.map((node) => [node.id, node]));
      return derivedNodes.map((node) => {
        const old = byId.get(node.id);
        if (!old) {
          return node;
        }
        const next: NodeCard = {
          ...node,
          measured: old.measured,
          selected: old.selected,
          dragging: old.dragging,
          position: old.dragging ? old.position : node.position,
        };
        // Once a card is measured its real port positions win over the estimates — unless its
        // inlet/outlet list just changed, in which case keep estimates until the new DOM handles measure.
        if (
          old.measured?.width &&
          cellHandleSignature(old.data.cell) === cellHandleSignature(node.data.cell)
        ) {
          delete next.handles;
        }
        return next;
      });
    });
  }, [derivedNodes]);

  const onNodesChange = useCallback((changes: NodeChange<NodeCard>[]) => {
    setNodes((current) => {
      const updated = applyNodeChanges(changes, current);
      if (!updated.some((node) => node.measured?.width && node.handles)) {
        return updated;
      }
      return updated.map((node) => {
        if (node.measured?.width && node.handles) {
          const { handles: _estimates, ...rest } = node;
          return rest;
        }
        return node;
      });
    });
  }, []);

  const edges = useMemo<RouteEdge[]>(() => {
    const nodeHandles = new Map(
      nodes.map((node) => [
        node.id,
        {
          inlets: new Set(node.data.cell.inlets?.map((port) => port.id) ?? []),
          outlets: new Set(node.data.cell.outlets?.map((port) => port.id) ?? []),
        },
      ])
    );
    return descriptors.flatMap((descriptor) => {
      if (!descriptor.source || !descriptor.output) {
        return [];
      }
      const sourceHandle = outputRefKey(descriptor.binding);
      const sourcePorts = nodeHandles.get(descriptor.source.id);
      const receiverPorts = nodeHandles.get(descriptor.receiver.id);
      if (!sourcePorts?.outlets.has(sourceHandle) || !receiverPorts?.inlets.has(descriptor.port)) {
        return [];
      }
      const receiverLabel = compositionInstanceLabel(descriptor.receiver, instances);
      const sourceLabel = descriptor.output.label;
      const portName =
        inletsFor(descriptor.receiver.nodeId, routes[descriptor.receiver.id])?.find(
          (candidate) => candidate.id === descriptor.port
        )?.label ?? descriptor.port;
      const isSelected =
        selected.kind === 'route' &&
        selected.instanceId === descriptor.receiver.id &&
        selected.port === descriptor.port;
      return [
        {
          id: descriptor.id,
          type: 'route',
          selectable: false,
          source: descriptor.source.id,
          sourceHandle,
          target: descriptor.receiver.id,
          targetHandle: descriptor.port,
          data: {
            ariaLabel: `Select ${portName.toLowerCase()} route from ${sourceLabel} to ${receiverLabel}`,
            selected: isSelected,
            muted: descriptor.bypassed,
            related: Boolean(
              flowOfSelectedNode?.has(descriptor.receiver.id) &&
              flowOfSelectedNode.has(descriptor.source.id)
            ),
            badge: descriptor.identity ? null : descriptor.summary,
            category: categoryOfPacket(descriptor.output.packet),
            onSelect: () =>
              callbacksRef.current.onSelectRoute(descriptor.receiver.id, descriptor.port),
          },
        },
      ];
    });
  }, [nodes, instances, routes, selected, flowOfSelectedNode, descriptors]);

  // Frame the node tree whenever nodes are added or removed, so a new card is never off-screen.
  const instanceCount = useRef(instances.length);
  useEffect(() => {
    if (instanceCount.current !== instances.length) {
      instanceCount.current = instances.length;
      if (keepView.current) {
        keepView.current = false;
        return;
      }
      void fitView({ padding: 0.25, maxZoom: 1, duration: 200 });
    }
  }, [instances.length, fitView]);

  const handleTidy = () => {
    const connections = descriptors.flatMap((descriptor) =>
      descriptor.source ? [{ from: descriptor.source.id, to: descriptor.receiver.id }] : []
    );
    onTidy(tidyLayout(instances, connections));
    requestAnimationFrame(() => void fitView({ padding: 0.25, maxZoom: 1, duration: 300 }));
  };

  return (
    <div className={classes.root}>
      <div
        className={classes.flow}
        aria-label="Composition canvas"
        data-multi-selection={nodes.filter((node) => node.selected).length > 1 || undefined}
      >
        <ReactFlow<NodeCard, RouteEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          // `dragged` holds every card that moved, so a multi-selection lands together.
          onNodeDragStop={(_event, _node, dragged) =>
            onMoveNodes(
              Object.fromEntries(
                dragged.map((node) => [
                  node.id,
                  { x: Math.round(node.position.x), y: Math.round(node.position.y) },
                ])
              )
            )
          }
          onPaneClick={() => {
            setContextMenu(null);
            onSelectCanvas();
          }}
          onPaneContextMenu={(event) => {
            event.preventDefault();
            const at = {
              x: (event as ReactMouseEvent).clientX,
              y: (event as ReactMouseEvent).clientY,
            };
            const point = screenToFlowPosition(at);
            setContextMenu({
              screen: at,
              canvas: { x: Math.round(point.x / 10) * 10, y: Math.round(point.y / 10) * 10 },
            });
          }}
          colorMode={colorScheme}
          snapToGrid
          snapGrid={[10, 10]}
          fitView
          fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
          minZoom={0.3}
          maxZoom={1.5}
          nodesConnectable={false}
          // Ctrl/Cmd-click adds to the selection and Shift-drag box-selects; dragging any
          // selected card moves the whole group. Delete must not drop cards from the canvas
          // while leaving their nodes in the node tree.
          multiSelectionKeyCode={['Control', 'Meta']}
          deleteKeyCode={null}
          nodesFocusable={false}
          edgesFocusable={false}
          zoomOnScroll={false}
          preventScrolling={false}
          zoomActivationKeyCode={['Control', 'Meta']}
        >
          {/* Dots, not lines: nothing snaps to the grid, so it only gives a sense of scale. */}
          <Background
            variant={BackgroundVariant.Dots}
            gap={20}
            size={1.6}
            color="color-mix(in srgb, var(--panel-well) 20%, var(--panel-body))"
          />
          <Panel position="bottom-left" className={classes.tools}>
            <Menu position="top-start" withinPortal>
              <Menu.Target>
                <Button variant="light">Add node</Button>
              </Menu.Target>
              <Menu.Dropdown>
                <NodeMenuItems onPick={(nodeId) => onAddNode(nodeId)} />
              </Menu.Dropdown>
            </Menu>
            <Button
              variant="default"
              disabled={instances.length === 0}
              onClick={handleTidy}
              title="Rearrange nodes top to bottom by signal flow. Connections are not changed."
            >
              Tidy
            </Button>
          </Panel>
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable className={classes.minimap} />
        </ReactFlow>
      </div>
      <Menu
        opened={contextMenu !== null}
        onChange={(opened) => !opened && setContextMenu(null)}
        position="bottom-start"
        withinPortal
      >
        <Menu.Target>
          <div
            className={classes.contextAnchor}
            style={{ left: contextMenu?.screen.x ?? 0, top: contextMenu?.screen.y ?? 0 }}
          />
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>Add node here</Menu.Label>
          <NodeMenuItems
            onPick={(nodeId) => {
              if (contextMenu) {
                keepView.current = true;
                onAddNode(nodeId, contextMenu.canvas);
              }
            }}
          />
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}

export function CompositionCanvas(props: CompositionCanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasBody {...props} />
    </ReactFlowProvider>
  );
}
