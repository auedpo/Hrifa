/**
 * Pure rules the DockStage adds on top of the layout core (src/lib/stage): minSize enforcement from a docker's active
 * panel, and a guard that refuses a tree edit that would leave an open docker below its minimum. No React, no DOM.
 *
 * minSize policy: a module's `minSize` is a size class, read as a floor in rem (width: narrow 12, regular 30, wide 42;
 * height: short 6, regular 30, tall 42; the boundaries of the size scale).
 */
import {
  HEIGHT_CLASSES,
  SIZE_LARGE_MIN_REM,
  SIZE_MIN_HEIGHT_REM,
  SIZE_MIN_WIDTH_REM,
  SIZE_SMALL_MAX_REM,
  WIDTH_CLASSES,
  solveTree,
  treeDockers,
  type Docker,
  type DockerMin,
  type ModuleMeta,
  type ModuleRegistry,
  type Workspace,
} from '../../lib/stage';

const WIDTH_FLOOR_REM = [SIZE_MIN_WIDTH_REM, SIZE_SMALL_MAX_REM, SIZE_LARGE_MIN_REM] as const;
const HEIGHT_FLOOR_REM = [SIZE_MIN_HEIGHT_REM, SIZE_SMALL_MAX_REM, SIZE_LARGE_MIN_REM] as const;
const EPS = 0.01;

/** The least width (rem) a module's `minSize` asks for. */
export const minWidthRem = (m: ModuleMeta): number =>
  WIDTH_FLOOR_REM[Math.max(0, WIDTH_CLASSES.indexOf(m.minSize.width))];

/** The least height (rem, header strip included) a module's `minSize` asks for. */
export const minHeightRem = (m: ModuleMeta): number =>
  HEIGHT_FLOOR_REM[Math.max(0, HEIGHT_CLASSES.indexOf(m.minSize.height))];

/** The solver's `minOf` for a registry: the active panel's `minSize` as floors in rem (the Stage minimum when none). */
export const dockerMinOf =
  (registry: ModuleRegistry) =>
  (d: Docker): DockerMin => {
    const m = d.active !== null ? registry.get(d.active) : undefined;
    return m
      ? { width: minWidthRem(m), height: minHeightRem(m) }
      : { width: SIZE_MIN_WIDTH_REM, height: SIZE_MIN_HEIGHT_REM };
  };

/**
 * Problems of a tree at a measured size: open dockers whose solved room is below their active panel's minimum even
 * after the narrow rule collapsed what it could (`w:<docker id>`, `h:<docker id>`). A docker the narrow rule collapses
 * to a strip is not a problem: that is how a narrow window is handled.
 */
export function treeMinProblems(
  s: Workspace,
  registry: ModuleRegistry,
  widthRem: number,
  heightRem: number,
  selected?: string
): string[] {
  const minOf = dockerMinOf(registry);
  const boxes = solveTree(s.tree, widthRem, heightRem, { minOf, collapsed: s.collapsed, selected });
  const out: string[] = [];
  for (const d of treeDockers(s.tree)) {
    const box = boxes.get(d.id);
    if (!box || box.state !== 'open') {
      continue;
    }
    const min = minOf(d);
    if (box.width < min.width - EPS) {
      out.push(`w:${d.id}`);
    }
    if (box.height < min.height - EPS) {
      out.push(`h:${d.id}`);
    }
  }
  return out;
}

/**
 * (Policy: only layout edits such as sends and moves are guarded; opening or showing a panel never is, so the Chords
 * tool can always force its panel into view, narrow window included.)
 * `next`, unless it leaves some open docker below its minimum that was not already below it in `prev`; then `prev`
 * (refused). With no measured size (width or height not above 0) nothing can be judged and `next` is returned.
 */
export function guardedTree(
  prev: Workspace,
  next: Workspace,
  registry: ModuleRegistry,
  widthRem: number,
  heightRem: number,
  selected?: string
): Workspace {
  if (next === prev || !(widthRem > 0) || !(heightRem > 0)) {
    return next;
  }
  const before = new Set(treeMinProblems(prev, registry, widthRem, heightRem, selected));
  return treeMinProblems(next, registry, widthRem, heightRem, selected).every((p) => before.has(p))
    ? next
    : prev;
}
