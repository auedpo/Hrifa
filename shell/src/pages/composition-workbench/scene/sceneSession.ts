import { useStoreSelector } from '../../../lib/core/react';
import type { ReadonlyStore } from '../../../lib/core/store';
import { useGatedStore } from '../PanelParkGate';
import { PIXELS_PER_QUARTER, clampArrangerZoom } from './arrangerGeometry';

/**
 * The Outliner's per-viewer session (workbench O2a): which scene is active and which row is selected.
 * The viewer's, like `auditionPreferences.ts`: a key outside the project prefix, never project data,
 * never in history. A stale id (a deleted scene or row) is the panel's to ignore.
 */
export const SCENE_SESSION_KEY = 'hrifa.scene-session.v1';

export interface SceneSession {
  activeSceneId: string | null;
  selectedId: string | null;
  /** The Arranger's row heights in rem, by row id (O2d): the viewer's, never project data or history. */
  rowHeights: Record<string, number>;
  /** Arranger bands folded shut, by Collection id (TK2): the viewer's, never project data or history. */
  collapsedBands: string[];
  /** Arranger horizontal timeline zoom in pixels per quarter note (the viewer's, never project data). */
  arrangerZoom: number;
  /** Properties "Used by" table open (L5): the viewer's, default folded. */
  usersOpen: boolean;
  /**
   * The play start follows the selected clip's start (fixes-2 M11 row 8; W-146): the viewer's, default on. Clicks
   * on empty timeline space always move it ("DAW law"); this switch covers only clips. A toolbar button will
   * flip this same value.
   */
  playStartFollowsSelection: boolean;
  /** The open Properties tab (U6): the viewer's. A tab that does not apply to the selection is not shown (see `resolvePropertiesTab`). */
  propertiesTab: PropertiesTab;
  /** The last tab chosen while an object, and while a collection, was selected (U6). */
  lastObjectTab: PropertiesTab;
  lastCollectionTab: PropertiesTab;
}

export const PROPERTIES_TABS = [
  'scene',
  'collection',
  'track',
  'object',
  'modifiers',
  'data',
] as const;
export type PropertiesTab = (typeof PROPERTIES_TABS)[number];
/** The selection id of the master track (same string as the Arranger's master row id; the master has no block). */
export const MASTER_SELECTION_ID = 'master';
export type PropertiesKind = 'object' | 'collection' | 'track' | 'master' | 'none';

/** The collection and track a selection sits in (or is): which of the Collection and Track tabs apply. */
export interface PropertiesScope {
  collectionId?: string | undefined;
  trackId?: string | undefined;
}

/**
 * The tabs that apply to a selection: Scene always; Collection and Track when the selection is, or sits in,
 * one (M4, human 2026-12-03); Object, Modifiers and Data for an object.
 */
export function liveTabs(
  kind: PropertiesKind,
  scope: PropertiesScope = {}
): readonly PropertiesTab[] {
  const collection: PropertiesTab[] = scope.collectionId === undefined ? [] : ['collection'];
  const track: PropertiesTab[] = scope.trackId === undefined ? [] : ['track'];
  switch (kind) {
    case 'object':
      return ['scene', ...collection, ...track, 'object', 'modifiers', 'data'];
    case 'collection':
      return ['scene', 'collection'];
    case 'track':
      return ['scene', ...collection, 'track'];
    case 'master':
      return ['scene', 'track'];
    default:
      return ['scene'];
  }
}

/**
 * The tab to show: the open one when it applies, else the last one used for this kind of selection
 * when that applies, else the kind's own tab (Collection, Object) or Scene for nothing.
 */
export function resolvePropertiesTab(
  session: Pick<SceneSession, 'propertiesTab' | 'lastObjectTab' | 'lastCollectionTab'>,
  kind: PropertiesKind,
  scope: PropertiesScope = {}
): PropertiesTab {
  const live = liveTabs(kind, scope);
  if (live.includes(session.propertiesTab)) {
    return session.propertiesTab;
  }
  // A track or the Master has its own tab: the last Collection tab says nothing about it (a track inside a
  // collection would otherwise open on the Collection tab, M4 regression found by the arc gate).
  const last = kind === 'object' ? session.lastObjectTab : session.lastCollectionTab;
  if ((kind === 'object' || kind === 'collection') && live.includes(last)) {
    return last;
  }
  return kind === 'none' ? 'scene' : kind === 'master' ? 'track' : kind;
}

const tabOr = (value: unknown, fallback: PropertiesTab): PropertiesTab =>
  PROPERTIES_TABS.find((tab) => tab === value) ?? fallback;

export const ROW_HEIGHT_MIN_REM = 1.5;
export const ROW_HEIGHT_MAX_REM = 8;
export const ROW_HEIGHT_DEFAULT_REM = 2.5;

const EMPTY: SceneSession = {
  activeSceneId: null,
  selectedId: null,
  rowHeights: {},
  collapsedBands: [],
  arrangerZoom: PIXELS_PER_QUARTER,
  usersOpen: false,
  playStartFollowsSelection: true,
  propertiesTab: 'object',
  lastObjectTab: 'object',
  lastCollectionTab: 'collection',
};

/** A row's height in rem: the remembered one (kept within the limits) or the default. */
export function rowHeightRem(session: Pick<SceneSession, 'rowHeights'>, rowId: string): number {
  const value = session.rowHeights[rowId];
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(ROW_HEIGHT_MAX_REM, Math.max(ROW_HEIGHT_MIN_REM, value))
    : ROW_HEIGHT_DEFAULT_REM;
}

function heightsOrEmpty(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    for (const [id, height] of Object.entries(value)) {
      if (typeof height === 'number' && Number.isFinite(height)) {
        out[id] = height;
      }
    }
  }
  return out;
}
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: SceneSession } | null = null;

function readRaw(): string | null {
  try {
    return localStorage.getItem(SCENE_SESSION_KEY);
  } catch {
    return null;
  }
}

const idOrNull = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);

export function readSceneSession(): SceneSession {
  const raw = readRaw();
  if (cache && cache.raw === raw) {
    return cache.value;
  }
  let value = EMPTY;
  try {
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    value = {
      activeSceneId: idOrNull(parsed.activeSceneId),
      selectedId: idOrNull(parsed.selectedId),
      rowHeights: heightsOrEmpty(parsed.rowHeights),
      collapsedBands: Array.isArray(parsed.collapsedBands)
        ? parsed.collapsedBands.filter((id): id is string => typeof id === 'string')
        : [],
      arrangerZoom: clampArrangerZoom(parsed.arrangerZoom as number),
      usersOpen: parsed.usersOpen === true,
      playStartFollowsSelection: parsed.playStartFollowsSelection !== false,
      propertiesTab: tabOr(parsed.propertiesTab, 'object'),
      lastObjectTab: tabOr(parsed.lastObjectTab, 'object'),
      lastCollectionTab: tabOr(parsed.lastCollectionTab, 'collection'),
    };
  } catch {
    // A damaged value reads as empty.
  }
  cache = { raw, value };
  return value;
}

export function writeSceneSession(patch: Partial<SceneSession>) {
  const next = { ...readSceneSession(), ...patch };
  try {
    localStorage.setItem(SCENE_SESSION_KEY, JSON.stringify(next));
  } catch {
    // Kept in memory for this session when storage is unavailable.
  }
  cache = { raw: readRaw(), value: next };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The session as a read-only store, so `useStoreSelector` can read slices of it. */
export const sceneSessionStore: ReadonlyStore<SceneSession> = {
  get: readSceneSession,
  subscribe(listener) {
    return { terminate: subscribe(listener) };
  },
  subscribeReact: subscribe,
};

/**
 * One slice of the viewer's session. The reader redraws only when the slice changes (`isEqual`,
 * default `Object.is`), so a zoom or row-height change does not redraw a panel that does not show it.
 */
export function useSceneSessionSelector<S>(
  selector: (session: SceneSession) => S,
  isEqual: (prev: S, next: S) => boolean = Object.is
): S {
  return useStoreSelector(useGatedStore(sceneSessionStore), selector, isEqual);
}

/** Only the session fields the Arranger shows: a Properties tab change does not redraw it. */
export function useArrangerSession() {
  return useSceneSessionSelector(
    (current) => ({
      selectedId: current.selectedId,
      arrangerZoom: current.arrangerZoom,
      rowHeights: current.rowHeights,
      collapsedBands: current.collapsedBands,
    }),
    (a, b) =>
      a.selectedId === b.selectedId &&
      a.arrangerZoom === b.arrangerZoom &&
      a.rowHeights === b.rowHeights &&
      a.collapsedBands === b.collapsedBands
  );
}
