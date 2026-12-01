import { useCallback } from 'react';
import { MAX_VELOCITY_LANE_HEIGHT, MIN_VELOCITY_LANE_HEIGHT } from '../../components/PianoRoll';
import { createPersistedStore } from '../../lib/core';
import { useStore } from '../../lib/core/react';
import {
  isNotationId,
  isNotationRoot,
  type NotationId,
  type NotationRoot,
} from '../../lib/pitch-output/notation';
import { useGatedStore } from './PanelParkGate';
import { parseRatioGrid, type RhythmGridScope } from './rhythmRollModel';
import { TUNING_ROW_SOURCES, type TuningRowSource } from './tuningRows';

/**
 * Per-viewer settings of the Notes editor: the length and velocity a newly entered note gets
 * (set by dragging sideways and up or down while entering one) and the grid subdivision. Like the
 * New data-block defaults they live under a key outside the workbench prefix, so a saved project never captures them, and they are never
 * recorded in history or written to a data-block.
 */
export const NOTE_EDITOR_PREFERENCES_KEY = 'hrifa.note-editor.v1';

export const MIN_ENTRY_LENGTH = 1 / 32;
export const MAX_ENTRY_LENGTH = 64;
/** The quietest remembered entry velocity, so a remembered 0% cannot make silent notes. */
export const MIN_ENTRY_VELOCITY = 0.01;

/** A grid choice: `quarters` is null for the automatic grid, which adapts to the zoom. */
export interface GridOption {
  id: string;
  label: string;
  /** The roll's corner label for this grid (W-125): `1/2`, or `1/2 3t` for a triplet. */
  guide: string;
  quarters: number | null;
}

/** Whole-note fractions 1/1 to 1/32, then the triplets (three in the time of two). */
export const GRID_OPTIONS: GridOption[] = [
  { id: 'auto', label: 'Auto', guide: 'Auto', quarters: null },
  ...[1, 2, 4, 8, 16, 32].map((division) => ({
    id: `1/${division}`,
    label: `1/${division}`,
    guide: `1/${division}`,
    quarters: 4 / division,
  })),
  ...[2, 4, 8, 16, 32].map((division) => ({
    id: `1/${division}T`,
    label: `1/${division} triplet`,
    guide: `1/${division} 3t`,
    quarters: ((4 / division) * 2) / 3,
  })),
];

/** The inspector Actions panel's collapsible sections, in display order. */
export const ACTION_SECTION_IDS = ['time', 'pitch', 'values', 'clipboard'] as const;
export type ActionSectionId = (typeof ACTION_SECTION_IDS)[number];

export interface NoteEditorPreferences {
  /** Quarter notes; null until the viewer has set one (the grid unit is used). */
  entryLength: number | null;
  /** 0 to 1; null until the viewer has set one (the default entry velocity is used). */
  entryVelocity: number | null;
  /** The id of a `GRID_OPTIONS` entry. */
  grid: string;
  /** The velocity lane under the roll is collapsed to its header. */
  velocityLaneCollapsed: boolean;
  /** The velocity lane's height in pixels; null until the viewer has dragged it (the default is used). */
  laneHeight: number | null;
  /** The Actions panel sections that are open (several at once; all open until the viewer closes some). */
  actionSections: ActionSectionId[];
  /** Flip the ruler X-zoom and key-gutter Y-zoom drag directions. */
  invertZoomDrag: boolean;
  /** School A tuning-aware row source for the roll (`12-edo` keeps default 128-row layout). */
  tuningRowSource: TuningRowSource;
  /** Show only Subset rows instead of Full Field with Subset highlighted. */
  tuningFolded: boolean;
  /** Selected Desk `pitch-set` block id when `tuningRowSource === 'desk-pitch-set'`. */
  tuningDeskBlockId: string | null;
  /** Render octave-shifted JI ratios as unfolded fractions (`3/1`) instead of `ratio (+/- octave)`. */
  unfoldedRatioLabels: boolean;
  /** Polyrhythmic ratio grid override (`"3:4"`, `"5:4"`, etc.), or null when using standard `grid`. */
  ratioGrid: string | null;
  /** Whether a polyrhythmic ratio grid divides each bar or each beat. */
  ratioGridScope: RhythmGridScope;
  /** Preserve the radial ratio menu's odd-limit window (`ringStart`) across open/close. */
  radialKeepLimit: boolean;
  /** Treat the clicked anchor pitch as 1/1 for radial hub clock projection & relative readout. */
  radialAnchorAsUnison: boolean;
  /** Local viewer override for note/roll notation (`null` follows the project setting). */
  notationOverride: NotationId | null;
  /** Local viewer override for 1/1 reference letter (`null` follows the project setting). */
  notationRootOverride: NotationRoot | null;
  /** Remembered `Pitch | Rhythm` editor mode override per data-block id (bounded). */
  editorModeByBlockId: Record<string, 'pitch' | 'rhythm'>;
}

const MAX_REMEMBERED_EDITOR_MODES = 200;

const defaults: NoteEditorPreferences = {
  entryLength: null,
  entryVelocity: null,
  grid: 'auto',
  velocityLaneCollapsed: false,
  laneHeight: null,
  actionSections: [...ACTION_SECTION_IDS],
  invertZoomDrag: false,
  tuningRowSource: '12-edo',
  tuningFolded: false,
  tuningDeskBlockId: null,
  unfoldedRatioLabels: false,
  ratioGrid: null,
  ratioGridScope: 'bar',
  radialKeepLimit: false,
  radialAnchorAsUnison: false,
  notationOverride: null,
  notationRootOverride: null,
  editorModeByBlockId: {},
};

function sanitizeEditorModeMap(value: unknown): Record<string, 'pitch' | 'rhythm'> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([id, mode]) => id.length > 0 && (mode === 'pitch' || mode === 'rhythm')
  ) as Array<[string, 'pitch' | 'rhythm']>;
  const bounded =
    entries.length > MAX_REMEMBERED_EDITOR_MODES
      ? entries.slice(entries.length - MAX_REMEMBERED_EDITOR_MODES)
      : entries;
  return Object.fromEntries(bounded);
}

/** The known section ids of a stored value, in display order; anything else reads as all open. */
function knownSections(value: unknown): ActionSectionId[] {
  if (!Array.isArray(value)) {
    return [...ACTION_SECTION_IDS];
  }
  return ACTION_SECTION_IDS.filter((id) => value.includes(id));
}

function clampFinite(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : null;
}

function parseNoteEditorPreferences(raw: unknown): NoteEditorPreferences {
  if (typeof raw !== 'object' || raw === null) {
    return { ...defaults, actionSections: [...ACTION_SECTION_IDS] };
  }
  const parsed = raw as Record<string, unknown>;
  const length = parsed.entryLength;
  return {
    entryLength:
      typeof length === 'number' &&
      Number.isFinite(length) &&
      length >= MIN_ENTRY_LENGTH &&
      length <= MAX_ENTRY_LENGTH
        ? length
        : null,
    entryVelocity:
      typeof parsed.entryVelocity === 'number' &&
      Number.isFinite(parsed.entryVelocity) &&
      parsed.entryVelocity >= MIN_ENTRY_VELOCITY &&
      parsed.entryVelocity <= 1
        ? parsed.entryVelocity
        : null,
    grid:
      typeof parsed.grid === 'string' && GRID_OPTIONS.some((option) => option.id === parsed.grid)
        ? parsed.grid
        : defaults.grid,
    velocityLaneCollapsed: parsed.velocityLaneCollapsed === true,
    laneHeight:
      typeof parsed.laneHeight === 'number' &&
      Number.isFinite(parsed.laneHeight) &&
      parsed.laneHeight >= MIN_VELOCITY_LANE_HEIGHT &&
      parsed.laneHeight <= MAX_VELOCITY_LANE_HEIGHT
        ? parsed.laneHeight
        : null,
    actionSections: knownSections(parsed.actionSections),
    invertZoomDrag: parsed.invertZoomDrag === true,
    tuningRowSource:
      typeof parsed.tuningRowSource === 'string' &&
      (TUNING_ROW_SOURCES as readonly string[]).includes(parsed.tuningRowSource)
        ? (parsed.tuningRowSource as TuningRowSource)
        : defaults.tuningRowSource,
    tuningFolded: parsed.tuningFolded === true,
    tuningDeskBlockId:
      typeof parsed.tuningDeskBlockId === 'string' && parsed.tuningDeskBlockId.trim()
        ? parsed.tuningDeskBlockId
        : null,
    unfoldedRatioLabels: parsed.unfoldedRatioLabels === true,
    ratioGrid:
      typeof parsed.ratioGrid === 'string'
        ? (parseRatioGrid(parsed.ratioGrid)?.label ?? null)
        : null,
    ratioGridScope: parsed.ratioGridScope === 'beat' ? 'beat' : 'bar',
    radialKeepLimit: parsed.radialKeepLimit === true,
    radialAnchorAsUnison: parsed.radialAnchorAsUnison === true,
    notationOverride: isNotationId(parsed.notationOverride) ? parsed.notationOverride : null,
    notationRootOverride: isNotationRoot(parsed.notationRootOverride)
      ? parsed.notationRootOverride
      : null,
    editorModeByBlockId: sanitizeEditorModeMap(parsed.editorModeByBlockId),
  };
}

function sanitizePatchWrite(next: NoteEditorPreferences): NoteEditorPreferences {
  return {
    ...next,
    entryLength: clampFinite(next.entryLength, MIN_ENTRY_LENGTH, MAX_ENTRY_LENGTH),
    entryVelocity: clampFinite(next.entryVelocity, MIN_ENTRY_VELOCITY, 1),
    laneHeight: clampFinite(next.laneHeight, MIN_VELOCITY_LANE_HEIGHT, MAX_VELOCITY_LANE_HEIGHT),
    actionSections: knownSections(next.actionSections),
    ratioGrid:
      typeof next.ratioGrid === 'string' ? (parseRatioGrid(next.ratioGrid)?.label ?? null) : null,
    ratioGridScope: next.ratioGridScope === 'beat' ? 'beat' : 'bar',
    notationOverride: isNotationId(next.notationOverride) ? next.notationOverride : null,
    notationRootOverride: isNotationRoot(next.notationRootOverride)
      ? next.notationRootOverride
      : null,
    editorModeByBlockId: sanitizeEditorModeMap(next.editorModeByBlockId),
  };
}

const noteEditorPreferencesStore = createPersistedStore<NoteEditorPreferences>({
  key: NOTE_EDITOR_PREFERENCES_KEY,
  defaultValue: () => ({ ...defaults, actionSections: [...ACTION_SECTION_IDS] }),
  parse: parseNoteEditorPreferences,
});

export function readNoteEditorPreferences(): NoteEditorPreferences {
  return noteEditorPreferencesStore.get();
}

export function writeNoteEditorPreferences(patch: Partial<NoteEditorPreferences>) {
  noteEditorPreferencesStore.set((prev) => sanitizePatchWrite({ ...prev, ...patch }));
}

/** The note editor's per-viewer settings, shared live between every editor that uses them. */
export function useNoteEditorPreferences() {
  const value = useStore(useGatedStore(noteEditorPreferencesStore));
  const update = useCallback(
    (patch: Partial<NoteEditorPreferences>) => writeNoteEditorPreferences(patch),
    []
  );
  return [value, update] as const;
}
