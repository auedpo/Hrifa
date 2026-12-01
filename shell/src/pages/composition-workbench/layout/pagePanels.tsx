/**
 * The five dock panels that show the PAGE's own state (M4d): `canvas`, `desk`, `node-detail`, `data-block-editor` and
 * `inspector`. The page used to build their elements on every render and hand them down in one context value, so any
 * page-state change (opening a data-block, a dock tab switch) redrew all five. Now each is a stable, prop-less component
 * (registered through `workbenchPanel`, like the scene panels) that reads exactly what it shows, each from its own
 * context:
 * - `PageServicesContext`: the page's actions and the output store. Never changes (the actions delegate to the latest
 *   handlers), so reading it never redraws a panel.
 * - `ShownNodeContext`, `ShownInspectorTargetContext`: which node is shown and what the inspector targets; they change
 *   only when the open node, the open data-block or the selection changes.
 * - `EditorTargetContext`: the open data-block id. Only the data-block editor and the inspector read it.
 * - `RoutesContext`: the nodes' route states. The canvas instances come from the data-block ops provider
 *   (`useDataBlockInstances`), the published outputs from the output store (each panel subscribes itself).
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Text, Title } from '@mantine/core';
import { Surface } from '../../../components/Surface/Surface';
import { CompositionCanvas } from '../components/CompositionCanvas';
import { CompositionInspector } from '../components/CompositionInspector';
import { BlankFloor, DataBlockEditorSlot } from '../components/DataBlockEditorSlot';
import { DeskView } from '../components/DeskView';
import type { Position } from '../compositionLayout';
import type { CompositionOutputRef } from '../compositionRouting';
import {
  compositionInstanceLabel,
  type CompositionInspectorTarget,
  type CompositionNodeId,
  type NodeRouteStates,
} from '../compositionWorkspace';
import type { PacketBlock } from '../dataBlock';
import { useDataBlockInstances } from '../dataBlockOps';
import { NodeInstanceHost } from '../runtime/NodeInstanceHost';
import type { OutputStore } from '../runtime/outputStore';
import { useOutputs } from '../runtime/useOutputs';
import classes from '../CompositionWorkbench.module.css';

/** What the panels ask the page to do. One stable object: each method calls the page's latest handler. */
export interface PageActions {
  openDataBlock(id: string): void;
  makeSource(dataBlock: PacketBlock): void;
  selectNode(instanceId: string): void;
  selectRoute(instanceId: string, port: string): void;
  selectCanvas(): void;
  placeNodes(positions: Record<string, Position>): void;
  addNode(nodeId: CompositionNodeId, position?: Position, dataBlockId?: string): void;
  removeNode(instanceId: string): void;
  bindPort(
    instanceId: string,
    nodeId: CompositionNodeId,
    port: string,
    source: CompositionOutputRef | null
  ): void;
  addChannel(instanceId: string): void;
  removeChannel(instanceId: string, port: string): void;
  routeTreatment(instanceId: string, port: string, treatment: unknown): void;
  clearEditorTarget(): void;
  setNodeSlot(element: HTMLElement | null): void;
}

export interface PageServices {
  actions: PageActions;
  outputStore: OutputStore;
}

export interface ShownNode {
  /** The node whose view is shown, or null while a data-block is open (or nothing is). */
  instanceId: string | null;
  /** No data-block and no existing node is open: the panel is blank. */
  blank: boolean;
}

const PageServicesContext = createContext<PageServices | null>(null);
const ShownNodeContext = createContext<ShownNode | null>(null);
const ShownInspectorTargetContext = createContext<CompositionInspectorTarget | null>(null);
const EditorTargetContext = createContext<string | null | undefined>(undefined);
const RoutesContext = createContext<NodeRouteStates | null>(null);

function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) {
    throw new Error(`${name} must be used within the workbench page.`);
  }
  return value;
}

export function PagePanelProvider({
  services,
  shownNode,
  inspectorTarget,
  editorTarget,
  routes,
  children,
}: {
  services: PageServices;
  shownNode: ShownNode;
  inspectorTarget: CompositionInspectorTarget;
  editorTarget: string | null;
  routes: NodeRouteStates;
  children: ReactNode;
}) {
  return (
    <PageServicesContext.Provider value={services}>
      <ShownNodeContext.Provider value={shownNode}>
        <ShownInspectorTargetContext.Provider value={inspectorTarget}>
          <EditorTargetContext.Provider value={editorTarget}>
            <RoutesContext.Provider value={routes}>{children}</RoutesContext.Provider>
          </EditorTargetContext.Provider>
        </ShownInspectorTargetContext.Provider>
      </ShownNodeContext.Provider>
    </PageServicesContext.Provider>
  );
}

/** The open data-block id; null means none is open (so `required` does not fit here). */
function useEditorTarget(): string | null {
  const value = useContext(EditorTargetContext);
  if (value === undefined) {
    throw new Error('EditorTargetContext must be used within the workbench page.');
  }
  return value;
}

function usePageServices(): PageServices {
  return required(useContext(PageServicesContext), 'PageServicesContext');
}

export function CanvasBody() {
  const { actions, outputStore } = usePageServices();
  const instances = useDataBlockInstances();
  const routes = required(useContext(RoutesContext), 'RoutesContext');
  const shown = required(useContext(ShownNodeContext), 'ShownNodeContext');
  const selected = required(useContext(ShownInspectorTargetContext), 'ShownInspectorTargetContext');
  const outputs = useOutputs(outputStore);
  return (
    <CompositionCanvas
      activeInstanceId={shown.instanceId}
      selected={selected}
      instances={instances}
      routes={routes}
      outputs={outputs}
      onSelectNode={actions.selectNode}
      onSelectRoute={actions.selectRoute}
      onSelectCanvas={actions.selectCanvas}
      onMoveNodes={actions.placeNodes}
      onTidy={actions.placeNodes}
      onAddNode={actions.addNode}
    />
  );
}

export function DeskBody() {
  const { actions } = usePageServices();
  const open = useMemo(
    () => (dataBlock: PacketBlock) => actions.openDataBlock(dataBlock.id),
    [actions]
  );
  return <DeskView onOpenDataBlock={open} onMakeSource={actions.makeSource} />;
}

export function NodeDetailBody() {
  const { actions, outputStore } = usePageServices();
  const instances = useDataBlockInstances();
  const routes = required(useContext(RoutesContext), 'RoutesContext');
  const shown = required(useContext(ShownNodeContext), 'ShownNodeContext');
  return (
    <div className={classes.detailBody}>
      {shown.blank && <BlankFloor />}
      {instances.map((instance) => (
        <NodeInstanceHost
          key={instance.id}
          store={outputStore}
          instanceId={instance.id}
          nodeId={instance.nodeId}
          instanceLabel={compositionInstanceLabel(instance, instances)}
          dataBlockId={instance.dataBlockId}
          shown={shown.instanceId === instance.id}
          routeState={routes[instance.id]}
          onBind={actions.bindPort}
          onAddChannel={actions.addChannel}
          onRemoveChannel={actions.removeChannel}
        />
      ))}
      {instances.length === 0 && (
        <Surface p="lg">
          <Title order={2} size="md">
            No nodes placed
          </Title>
          <Text c="dimmed" size="sm" mt="xs">
            Use Add node on the canvas, or right-click it, to place one.
          </Text>
        </Surface>
      )}
    </div>
  );
}

export function DataBlockEditorBody() {
  const { actions } = usePageServices();
  const editorTarget = useEditorTarget();
  return (
    <div className={classes.nodeHost}>
      <DataBlockEditorSlot dataBlockId={editorTarget} onMissing={actions.clearEditorTarget} />
    </div>
  );
}

export function InspectorBody() {
  const { actions, outputStore } = usePageServices();
  const instances = useDataBlockInstances();
  const routes = required(useContext(RoutesContext), 'RoutesContext');
  const shown = required(useContext(ShownNodeContext), 'ShownNodeContext');
  const selected = required(useContext(ShownInspectorTargetContext), 'ShownInspectorTargetContext');
  const editorTarget = useEditorTarget();
  const outputs = useOutputs(outputStore);
  return (
    <CompositionInspector
      selected={selected}
      activeInstanceId={shown.instanceId}
      dataBlockId={editorTarget}
      outputs={outputs}
      instances={instances}
      routes={routes}
      onRemoveNode={actions.removeNode}
      onNodeSlot={actions.setNodeSlot}
      onRouteTreatment={actions.routeTreatment}
    />
  );
}
