/**
 * A hook on the dock panels (M4d). `workbenchPanel` (`workbenchPanels.tsx`) wraps every registered panel in a
 * React `Profiler` that calls `notePanelCommit(id, ms)` after each commit of the panel's subtree, with the time React
 * spent rendering it. `redrawGuard.page.test.tsx` installs a counter to enforce which panels may redraw for which
 * action; in development, `redrawTimings.ts` installs a timer the human starts from the console.
 */
type PanelCommitProbe = (panelId: string, renderMs: number, phase: string) => void;

let probe: PanelCommitProbe | null = null;

/** Installs (or with null, removes) the commit probe. */
export function setPanelCommitProbe(next: PanelCommitProbe | null): void {
  probe = next;
}

export function notePanelCommit(panelId: string, renderMs = 0, phase = 'update'): void {
  probe?.(panelId, renderMs, phase);
}

type NodeCommitProbe = (nodeId: string) => void;

let nodeProbe: NodeCommitProbe | null = null;

/** Installs (or with null, removes) the node commit counter (`NodeInstanceHost` wraps each node view in a `Profiler`). */
export function setNodeCommitProbe(next: NodeCommitProbe | null): void {
  nodeProbe = next;
}

export function noteNodeCommit(nodeId: string): void {
  nodeProbe?.(nodeId);
}

type SectionCommitProbe = (sectionId: string) => void;

let sectionProbe: SectionCommitProbe | null = null;

/**
 * Installs (or with null, removes) the Properties section commit counter (M4d follow-up). Each Properties section
 * wraps itself in a `Profiler` that calls `noteSectionCommit(id)`; ids: `channel-strip`, `sends`, `insert-fx`, and
 * `insert-fx-card:<slotId>` for each Insert FX card; and each Mixer strip, `mixer-strip:<busId>` (the master strip:
 * `mixer-strip:master`). `redrawGuard.page.test.tsx` counts them.
 */
export function setSectionCommitProbe(next: SectionCommitProbe | null): void {
  sectionProbe = next;
}

export function noteSectionCommit(sectionId: string): void {
  sectionProbe?.(sectionId);
}
