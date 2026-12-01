/**
 * The workbench's panel kinds for the dock Stage (one-Stage M5, M6a): `canvas`, `desk`, `node-detail`, `data-block-editor`
 * and `chords` (the chord picker; it reads the page chord session, so it needs nothing from the page's panel nodes).
 * The kinds are static (module-level), so the registry is built once. The page owns what each panel shows and hands the
 * panel bodies that read the page's state through `pagePanels.tsx` (M4d): the Stage renders a panel through a portal at
 * its own place in the tree, so context from above the Stage reaches the panels, and a page render redraws only the
 * panel whose own input changed.
 *
 * `canvas`, `desk` and `node-detail` are `keepMounted`: the canvas measures its box, the desk keeps its scroll and
 * edit sessions, and the node editors publish their outputs from effects (until R2 and R3 move that out), so none
 * of them may unmount when its workspace does not show it or the person closes its tab.
 *
 * Every panel is registered through `registerPanel(workbenchPanel(id, Component))` (M4d). The dock calls
 * `render(size)` for EVERY panel on EVERY dock render, which any page-state change causes, and the result is a new
 * element each time. `workbenchPanel` returns a memoized, prop-less component (no panel uses its size) with a brand
 * type, and only a branded component can be registered, so a panel that is not memoized is a type error: opening a
 * data-block no longer redraws the Mixer, Arranger or Outliner. `workbenchPanel` also wraps the panel in a React
 * `Profiler` that reports each commit to `panelProbe.ts`, which `redrawGuard.page.test.tsx` counts for every panel.
 */
import {
  Profiler,
  memo,
  type ComponentType,
  type NamedExoticComponent,
  type ReactNode,
} from 'react';
import type { PanelKind } from '../../../components/Stage/dock';
import { HEIGHT_CLASSES, WIDTH_CLASSES, type SlotSize } from '../../../lib/stage';
import { ChordsPanel } from '../chordInput/ChordsPanel';
import { ArrangerPanel } from '../components/ArrangerPanel';
import { DeviceChainPanel } from '../components/DeviceChainPanel';
import { MixerPanel } from '../components/MixerPanel';
import { ObjectsPanel } from '../components/ObjectsPanel';
import { OutlinerPanel, PropertiesPanel } from '../components/ScenePanels';
import { ParkGate } from '../PanelParkGate';
import {
  CanvasBody,
  DataBlockEditorBody,
  DeskBody,
  InspectorBody,
  NodeDetailBody,
} from './pagePanels';
import { notePanelCommit } from './panelProbe';
import { installRedrawTimings } from './redrawTimings';
import {
  CANVAS_PANEL,
  CHORDS_PANEL,
  DATA_BLOCK_EDITOR_PANEL,
  DESK_PANEL,
  DEVICE_CHAIN_PANEL,
  INSPECTOR_PANEL,
  MIXER_PANEL,
  NODE_DETAIL_PANEL,
  OBJECTS_PANEL,
  ARRANGER_PANEL,
  OUTLINER_PANEL,
  PROPERTIES_PANEL,
} from './workbenchWorkspaces';
import classes from '../CompositionWorkbench.module.css';

declare const memoizedPanelBrand: unique symbol;
declare const registeredPanelBrand: unique symbol;

/** A panel component made by `workbenchPanel`: memoized, prop-less and counted. The only thing `registerPanel` takes. */
export type WorkbenchPanelComponent = NamedExoticComponent & {
  readonly [memoizedPanelBrand]: true;
};

/** A panel kind made by `registerPanel`. `WORKBENCH_KINDS` holds nothing else, so a hand-written kind does not compile. */
export type RegisteredPanelKind = PanelKind & { readonly [registeredPanelBrand]: true };

installRedrawTimings();

/** Ids of every panel made by `workbenchPanel` (the guard test compares them with the registered kinds). */
export const COUNTED_PANEL_IDS: string[] = [];

/** Memoizes a prop-less panel component and counts its commits (see the file comment). */
function workbenchPanel(id: string, Component: ComponentType): WorkbenchPanelComponent {
  COUNTED_PANEL_IDS.push(id);
  const Panel = memo(function WorkbenchPanel() {
    return (
      <Profiler id={id} onRender={(_id, phase, renderMs) => notePanelCommit(id, renderMs, phase)}>
        <Component />
      </Profiler>
    );
  });
  return Panel as unknown as WorkbenchPanelComponent;
}

type PanelDefinition = Omit<PanelKind, 'render'> & {
  panel: WorkbenchPanelComponent;
};

function registerPanel({ panel: Panel, ...kind }: PanelDefinition): RegisteredPanelKind {
  return { ...kind, render: () => <Panel /> } as unknown as RegisteredPanelKind;
}

/** One panel's body: fills its docker and clips (the node and editor panels scroll their own contents). */
function PanelSlot({
  which,
  scroll,
  children,
}: {
  which: string;
  scroll?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={scroll ? classes.dockPanelScroll : classes.dockPanel}
      data-workbench-panel={which}
    >
      {children}
    </div>
  );
}

const InspectorSlot = workbenchPanel(INSPECTOR_PANEL, () => (
  <PanelSlot which="inspector" scroll>
    <ParkGate>
      <InspectorBody />
    </ParkGate>
  </PanelSlot>
));
const CanvasSlot = workbenchPanel(CANVAS_PANEL, () => (
  <PanelSlot which="canvas">
    <CanvasBody />
  </PanelSlot>
));
const DeskSlot = workbenchPanel(DESK_PANEL, () => (
  <PanelSlot which="desk">
    <DeskBody />
  </PanelSlot>
));
const NodeDetailSlot = workbenchPanel(NODE_DETAIL_PANEL, () => (
  <PanelSlot which="nodeDetail" scroll>
    <NodeDetailBody />
  </PanelSlot>
));
const DataBlockEditorSlot = workbenchPanel(DATA_BLOCK_EDITOR_PANEL, () => (
  <PanelSlot which="dataBlockEditor" scroll>
    <ParkGate>
      <DataBlockEditorBody />
    </ParkGate>
  </PanelSlot>
));
const ChordsSlot = workbenchPanel(CHORDS_PANEL, () => <ChordsPanel />);
const ObjectsSlot = workbenchPanel(OBJECTS_PANEL, () => (
  <ParkGate>
    <ObjectsPanel />
  </ParkGate>
));
const OutlinerSlot = workbenchPanel(OUTLINER_PANEL, () => (
  <ParkGate>
    <OutlinerPanel />
  </ParkGate>
));
const PropertiesSlot = workbenchPanel(PROPERTIES_PANEL, () => (
  <ParkGate>
    <PropertiesPanel />
  </ParkGate>
));
const ArrangerSlot = workbenchPanel(ARRANGER_PANEL, () => (
  <ParkGate>
    <ArrangerPanel />
  </ParkGate>
));
const MixerSlot = workbenchPanel(MIXER_PANEL, () => (
  <ParkGate>
    <MixerPanel />
  </ParkGate>
));
const DeviceChainSlot = workbenchPanel(DEVICE_CHAIN_PANEL, () => (
  <ParkGate>
    <DeviceChainPanel />
  </ParkGate>
));

const SIZES: readonly SlotSize[] = WIDTH_CLASSES.flatMap((width) =>
  HEIGHT_CLASSES.map((height) => ({ width, height }))
);
const MIN_SIZE: SlotSize = { width: 'narrow', height: 'short' };

export const WORKBENCH_KINDS: readonly RegisteredPanelKind[] = [
  registerPanel({
    // keepMounted: the active node portals its setup controls into this panel's slot (`#nodeInspectorSlot`), so it must
    // not unmount when its tab is closed or its workspace does not show it.
    id: INSPECTOR_PANEL,
    title: 'Inspector',
    sizes: SIZES,
    minSize: MIN_SIZE,
    keepMounted: true,
    home: 'Tools',
    panel: InspectorSlot,
  }),
  registerPanel({
    id: CANVAS_PANEL,
    title: 'Canvas',
    sizes: SIZES,
    minSize: MIN_SIZE,
    keepMounted: true,
    home: 'Canvas',
    panel: CanvasSlot,
  }),
  registerPanel({
    id: DESK_PANEL,
    title: 'Desk',
    sizes: SIZES,
    minSize: MIN_SIZE,
    keepMounted: true,
    home: 'Desk',
    panel: DeskSlot,
  }),
  registerPanel({
    id: OBJECTS_PANEL,
    title: 'Objects',
    sizes: SIZES,
    minSize: MIN_SIZE,
    home: 'Desk',
    panel: ObjectsSlot,
  }),
  registerPanel({
    id: NODE_DETAIL_PANEL,
    title: 'Nodes',
    sizes: SIZES,
    minSize: MIN_SIZE,
    keepMounted: true,
    home: 'Detail',
    panel: NodeDetailSlot,
  }),
  registerPanel({
    id: DATA_BLOCK_EDITOR_PANEL,
    title: 'Data-block editor',
    sizes: SIZES,
    minSize: MIN_SIZE,
    home: 'Detail',
    panel: DataBlockEditorSlot,
  }),
  registerPanel({
    id: CHORDS_PANEL,
    title: 'Chords',
    sizes: SIZES,
    minSize: MIN_SIZE,
    home: 'Tools',
    panel: ChordsSlot,
  }),
  registerPanel({
    id: OUTLINER_PANEL,
    title: 'Outliner',
    sizes: SIZES,
    minSize: MIN_SIZE,
    home: 'Tools',
    panel: OutlinerSlot,
  }),
  registerPanel({
    id: PROPERTIES_PANEL,
    title: 'Properties',
    sizes: SIZES,
    minSize: MIN_SIZE,
    home: 'Detail',
    panel: PropertiesSlot,
  }),
  registerPanel({
    id: ARRANGER_PANEL,
    title: 'Arranger',
    sizes: SIZES,
    minSize: MIN_SIZE,
    home: 'Canvas',
    panel: ArrangerSlot,
  }),
  registerPanel({
    id: MIXER_PANEL,
    title: 'Mixer',
    sizes: SIZES,
    minSize: MIN_SIZE,
    home: 'Bottom',
    panel: MixerSlot,
  }),
  registerPanel({
    id: DEVICE_CHAIN_PANEL,
    title: 'Device Chain',
    sizes: SIZES,
    minSize: MIN_SIZE,
    home: 'Bottom',
    panel: DeviceChainSlot,
  }),
];
