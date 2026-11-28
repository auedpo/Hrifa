import type {
  ChordTemplate,
  LibraryEntry,
  MonzoExps,
  Note,
  TargetPoint,
  UpdateReport,
} from '../../../lib/harmonic-field';
import type { KeyboardMode, LinkedRoot } from '../audio/keymap';
import type { ModePlayback, ScaleDir } from '../audio/plan';
import type { ReverbSettings } from '../audio/reverb';
import type { ShelfAction, ShelfState } from './chordShelf';
import type { CompositeAction, CompositesState } from './composites';
import type { GenSpec, Method } from './generate';
import type { GenLibrary, OwnerKey, UpdateUndo } from './generatorLibrary';
import type { RelColor } from './intervalColor';
import type { ReachSettings } from './jiReach';
import type { Layout, PanelId, VizId } from './layout';
import type { LibSort } from './librarySort';
import type { LibCmp, LibFilters } from './libraryState';
import type { PatternAction, PatternsState } from './patterns';
import type { Pins } from './pins';
import type { MonzoSplit } from './primeSplit';
import type { RetAction, RetState } from './retuner';
import type { VizSettings } from './vizState';

/* --------------------------------------------------------------------------------------------------- shapes */
export type CmpRef = 'edo12' | 'picked' | 'ji' | 'medo';
export const CMP_REFS: readonly CmpRef[] = ['edo12', 'picked', 'ji', 'medo'];

/** The scale the last "Nearest scale" pick used: its targets above the mode root. */
export interface PickRef {
  name: string;
  kind: 'edo12' | 'ji';
  stretch: boolean;
  targets: TargetPoint[];
}

export interface Tab {
  id: string;
  /** Name typed by the user; null means the automatic name. */
  name: string | null;
  gen: GenSpec;
  /** Built from `gen`; not stored. */
  field: Note[];
  rep: Note;
  /** Inline message from the last generation (an error or a warning); '' when fine. */
  err: string;
  /** Selected field indices, ascending. */
  sel: number[];
  /** Which selected note is the root (an index into `sel`). */
  mode: number;
  /**
   * The stored selection (cents) and mode of a tab restored while its inputs did not build (a repeat saved mid-edit): kept
   * so the next save does not lose it, and re-matched by the first good build.
   */
  pending?: { cents: number[]; mode: number };
  /** Method of the last successful generation: a regeneration with the same method keeps the selection. */
  lastMethod: Method | null;
  /** The generator (an `OwnerKey`) this tab is linked to; see `ownerOfTab` for how an unlinked tab finds its owner. */
  link?: OwnerKey;
  /** The shelf chord this tab was reloaded from; chords stashed from the tab record it as their parent. */
  fromChord?: string;
  cmp: { ref: CmpRef; odd: number; m: number };
  pick: {
    scale: string;
    kind: 'edo12' | 'ji';
    stretch: boolean;
    m: number;
    /** The odd limit of the "Odd limit..." entry of the scale menu. */
    odd: number;
    ref: PickRef | null;
    /** Message after the last pick (or '' ). */
    msg: string;
    ok: boolean;
  };
}

/** The legacy flat saved subset (`subsets.v1`): read only to migrate into the generator library. */
export interface Saved {
  id: string;
  name: string;
  gen: GenSpec;
  selCents: number[];
  mode: number;
}

export type RingView = 'chromatic' | 'fifths';
export type Wave = 'sine' | 'harmonic';
/** How a scale preview runs: up to the repeat, or up and back down. */
export type { ModePlayback, ScaleDir };
export const SCALE_DIRS: readonly ScaleDir[] = ['up', 'updown'];
export const WAVES: readonly Wave[] = ['sine', 'harmonic'];

/** Pairs panel Color control: no color, the error severities, or the interval wheel. */
export type PairsColor = 'off' | 'error' | 'interval';
export const PAIRS_COLORS: readonly PairsColor[] = ['off', 'error', 'interval'];

/** Per-viewer UI settings (persisted in `settings.v1`). */
export interface UiSettings {
  /** The analysis panel the switcher column shows. */
  panel: PanelId;
  dockOpen: boolean;
  /** Chord finder tolerance in cents. */
  tol: number;
  ringView: RingView;
  ringSteps: number;
  /** Generator of the Fifths ring as typed. */
  ringGen: string;
  viz: Record<VizId, VizSettings>;
  wave: Wave;
  baseHz: number;
  /** 0 to 1. */
  volume: number;
  modeAtBase: boolean;
  /** Direction of every scale preview (Play scale, a key ring's preview). */
  scalePreview: ScaleDir;
  /** Mode previews from 1/1 (Parallel) or from the mode's own root (Relative); key 0 toggles. */
  modePlayback: ModePlayback;
  /** Saved list: show subsets of every collection, not only the current one. */
  savedAll: boolean;
  /** What the computer keys play (M8b): melody notes, shelf chords, or both. Optional in storage (absent = Notes). */
  keyboardMode: KeyboardMode;
  /** Linked melody (M8b, default off): the melody keys play the last pressed chord key's source subset. Optional in storage. */
  linkedMelody: boolean;
  /** Linked melody root (M8b, 2026-11-15): null = not chosen, the Developer menu default applies. Optional in storage. */
  linkedRoot: LinkedRoot | null;
  /** Legacy (M9): the pattern the Positional section used to show. Still loaded and saved so stored data survives, but since M8f every pattern is its own group and nothing reads it. Optional in storage. */
  positionalPattern: string | null;
  /** The Positional list order (M8e): Smoothest (default) or Scale order. Optional in storage. */
  positionalOrder: 'smoothest' | 'scale';
  /** Folded sections of the Chords panel (M8f): ids to true when folded (see `foldId`; `Record<string, boolean>`, only true is stored); absent = open. Ids starting `grp:` mean the opposite: a stored `grp:` id is an EXPANDED shape group (M8i). Optional in storage. */
  folds: Record<string, boolean>;
  /** M8i: merge chords with the same shape on different roots into one card (default true). Optional in storage. */
  groupShapes: boolean;
  /** M4 (H-24): the order of the cards inside a Chords-panel row and of the roots inside a shape group: Default (today's order), Root or Simplicity. Optional in storage. */
  chordSort: 'default' | 'root' | 'simplicity';
  /** M4 (H-24): reverse the active chord sort (Default included; default false). Optional in storage. */
  chordSortReverse: boolean;
  /** The Pairs panel Color control (M1, Scala-tools arc): Off (default), Error or Interval. Optional in storage. */
  pairsColor: PairsColor;
  /** Relative picker (M8e, H-34): how the bands are turned, From note (start at the source note's angle) or Fixed (unison at noon). Optional in storage. */
  relBands: 'from' | 'fixed';
  /** Relative picker (M8f, H-35): the interval pin bar's two ordered lists of exact ratio texts (ring pins for Rings and Near, monzo pins for Monzo), at most 128 each, no duplicates. Optional in storage. */
  pins: Pins;
  /** Relative picker (M8o, H-37): the Color menu shared by Rings, Near and Monzo and the pin cards: metric (Off, Prime default, Tenney, Odd limit, Error, Interval, Roughness), range (Fixed default | Fit to view) and the Monzo octave (Exact default | Reduced). Optional in storage. */
  relColor: RelColor;
  /** Relative picker (M9f, H-42): the Monzo header's per-prime complexity split: Norm (L1 default, L2, L-inf), Count octaves (default on) and Fit (default off). Optional in storage. */
  monzoSplit: MonzoSplit;
  /** Harmonic entropy (M9, H-39): the blur s in cents, 8 to 20 (default 17), one value for the Dissonance view, the picker Color metric and the Near overlay. Optional in storage. */
  heBlur: number;
  /** JI reach view (M10, H-43): the odd limit (5, 7, 9, 11, 13 or 15; default 7) and the tolerance in cents (0 to 100; default 15). Optional in storage. */
  reach: ReachSettings;
  /** The Pairs panel's added pitches (M3, H-20): canonical texts ("3/2", "701.955 c"), at most 4. Optional in storage. */
  pairsAdded: string[];
  /** The chord library dialog's search text and filters, Checked only included (M7c, H-30); kept when the dialog closes and across reloads. Optional in storage. */
  libFilters: LibFilters;
  /** The keys of the rows checked in the chord library, oldest first, at most 40 (M7c, H-30). Keys the library no longer has are dropped when it is read. Optional in storage. */
  libChecked: string[];
  /** The ids of the library shapes that are open (M7c, H-30). Optional in storage. */
  libOpen: string[];
  /** What the library ring compares a chord with: the whole field (default) or the subset (M7c, H-30). Optional in storage. */
  libCmp: LibCmp;
  /** The width of the chord library's ring panel in rem, set by dragging the splitter in the dialog (20 to 64; default 36). The ring scales with it. Optional in storage. */
  libSplit: number;
  /** The chord library table's sort (the column header last clicked and its direction), or null for the library's own order. Kept across reloads. Optional in storage. */
  libSort: LibSort | null;
  /** The shared reverb (A1, H-31): preset and mix; default Dry, mix 0 (the sound is unchanged). The impulse file is in IndexedDB, not here. Optional in storage. */
  reverb: ReverbSettings;
}

/**
 * Runtime state of the computer keys (never stored, reset on reload): the melody shift in repeats (`,` / `.`), the shelf page
 * (`[` / `]`, ten chords per page) and the chord the linked melody follows (a shelf chord id).
 */
export interface KeysRuntime {
  shift: number;
  page: number;
  link: string | null;
}

/**
 * Runtime state of the Relative pitches menu (M8, H-33; never stored, reset on reload): the Monzo exponents (kept between
 * menu openings, zeroed by Reset) and the last quiet line (a duplicate, a refused delete, the cap).
 */
export interface RelativeRuntime {
  monzo: MonzoExps;
  message: string | null;
  /** M8e: a request from the generator column's Rings | Near | Monzo buttons to open the picker in that view (the ring panel acts on it; `n` makes each press new). */
  open?: { view: RelativeOpenView; n: number } | null;
  /** M8g: the Product dialog's preview, the products not yet in the field (cents), drawn as ghost marks on the main ring while the dialog is open. */
  productGhosts?: readonly number[] | null;
}
export type RelativeOpenView = 'rings' | 'near' | 'monzo';

export interface Notice {
  kind: 'update' | 'copy';
  owner: OwnerKey;
  /** The generator's name when the notice was made. */
  name: string;
  report: UpdateReport;
  /** Update only: restores the generator and its exact previous subsets. */
  undo: UpdateUndo | null;
}

/** One sounding pitch: cents above 1/1 as played, and the field index it lights (-1 for none). */
export interface SoundingPitch {
  c: number;
  src: number;
}

export interface LabState {
  tabs: Tab[];
  active: number;
  nextTab: number;
  /** The generator library: user presets, Untitled generators, and every generator's subsets as pitches. */
  library: GenLibrary;
  /** The notice after an Update (with its undo) or a copy; runtime only, cleared by the next generator edit. */
  notice: Notice | null;
  /** Set when a library action was refused (a cap, an unbuildable generator); cleared by the next library action. */
  refusal: { reason: string } | null;
  /** The last `subset/load`: how many of the subset's pitches the field had; runtime only. */
  lastLoad: { id: string; found: number; missing: number } | null;
  /** The row the last Add produced or found (`duplicate`); runtime only. */
  lastAdded: { id: string; duplicate: boolean } | null;
  /**
   * Set when `subset/add` forked the tab into a new Untitled generator because it was edited or unsaved (the key of that
   * generator); runtime only, ended like the notice (a generator edit, switch or library change). Additive: nothing else reads it.
   */
  forkNote: { owner: OwnerKey; reason: 'unsaved' | 'edited' } | null;
  /** Field index pointed at, and the one pinned in the inspector. */
  hover: number | null;
  pin: number | null;
  /** Chord notes of a hovered chip (temporary) and of a clicked chip (kept). */
  chordHover: ReadonlySet<number> | null;
  /** The hovered chord's real pitches (cents above 1/1, stacked octaves kept) when its card carries them; else null. */
  chordHoverPitches: readonly number[] | null;
  chordPick: ReadonlySet<number> | null;
  /** A saved subset pointed at: shown on the ring and strip instead of the selection. */
  preview: readonly number[] | null;
  /** Field indices that sound right now (every view lights them). */
  sounding: ReadonlySet<number>;
  /** Field indices whose strip mark alone is lit: a pure target tone that is no field note (a Shift+click on a strip note). */
  soundingMarks: ReadonlySet<number>;
  /** Cents above 1/1 of sounding pitches that match no field note (drawn as ghost marks on the ring and strip). */
  soundingGhosts: readonly number[];
  /** Every sounding pitch as played (cents above 1/1 from the real Hz, stacked octaves kept) and the field note it lights (-1 none). */
  soundingPitches: readonly SoundingPitch[];
  /** Shelf chord ids that sound now (a chord key, hold 1, a click, Play selected): their Shelf cards light. Runtime only. */
  soundingChords: readonly string[];
  ui: UiSettings;
  layout: Layout;
  /** The chord finder's templates (user-editable; stored in `...chordfinder.v1`). */
  templates: ChordTemplate[];
  /**
   * M7: the outcome of the last `templates/addLibrary` (a chord added from the library, or the sentence saying why nothing
   * was): runtime only, never stored; ended by the next `templates/set` or `templates/addLibrary`.
   */
  templateNote: { text: string; refused: boolean } | null;
  /** The positional chord patterns (M9): the user's list, stored in `...patterns.v1` (see patterns.ts). */
  patterns: PatternsState;
  /** The retuner: card list, settings (stored in `...retuner.v1`) and the run (see retuner.ts). */
  retuner: RetState;
  /** The chord shelf: stashed chords, selection, sketch row (stored in `...chordshelf.v1`, see chordShelf.ts). */
  shelf: ShelfState;
  /** The composite gamuts (M8c): up to nine, stored in `...composites.v1` (see composites.ts). */
  composites: CompositesState;
  /** The computer keys' runtime state: melody shift, shelf page, linked chord (M8b). */
  keys: KeysRuntime;
  /** The Relative pitches menu's runtime state (M8, H-33). */
  relative: RelativeRuntime;
}

export const DEFAULT_PRESET = 'Harmonics 8–15';
export const DEFAULT_BASE_HZ = 261.6256;
export const DEFAULT_TOL = 18;
export const MAX_TABS = 12;
export const MAX_TEMPLATES = 64;
export const PICK_ED = 'ed';
/** The scale menu's "Odd limit..." entry: keep the notes whose odd limit is at most `pick.odd`. */
export const PICK_ODD = 'odd';

/* ---------------------------------------------------------------------------------------------------- actions */
export type Action =
  | { type: 'restore'; state: Partial<LabState> & Pick<LabState, 'tabs'> }
  | { type: 'tab/add'; gen?: GenSpec }
  | { type: 'tab/duplicate'; index?: number }
  | { type: 'tab/close'; index: number }
  | { type: 'tab/switch'; index: number }
  | { type: 'keys/shift'; by: number }
  | { type: 'keys/page'; by: number }
  | { type: 'keys/link'; id: string | null }
  | { type: 'tab/rename'; index: number; name: string }
  | { type: 'gen/patch'; patch: Partial<GenSpec> }
  | { type: 'gen/axis'; index: number; patch: Partial<GenSpec['axes'][number]> }
  | { type: 'gen/keepNew'; on: boolean }
  | { type: 'gen/prime'; slot: number }
  | { type: 'gen/primes'; on: boolean }
  /** M6: the odd limit filter; null (or anything that is not a whole number of at least 1) clears it. */
  | { type: 'gen/oddLimit'; limit: number | null }
  | { type: 'gen/preset'; name: string }
  | { type: 'gen/method'; method: Method }
  | { type: 'gen/custom'; custom: string; rep?: string }
  /** Clear (Cust and Rel only; any other method: no change): Cust text emptied, Rel notes back to just 1/1. */
  | { type: 'gen/clear' }
  /** Make cust: the current field becomes the Cust text and the tab switches to Cust (no change when already Cust). */
  | { type: 'gen/makeCust' }
  /**
   * Relative pitches (M8, H-33), on the active tab when its method is `relative` (else no change): add a note as pitch text
   * (a ratio `11/8` or cents `700 c`, folded into the repeat; a pitch already there, unreadable text or the 256 cap changes
   * nothing and leaves a quiet line in `relative.message`).
   */
  | { type: 'relative/add'; text: string }
  /** Remove the note at this FIELD index (every stored note that folds to that pitch); 1/1 is refused with a quiet line (it always stays). */
  | { type: 'relative/remove'; index: number }
  /**
   * M8p: the picker hands back its painted Monzo once, when it closes (clamped to -12..+12; runtime only). Painting itself is local
   * to the picker (`useLocalMonzo`): do not add a per-cell dispatch here, it re-renders the whole page on every cell.
   */
  | { type: 'relative/monzoSet'; monzo: MonzoExps }
  /** Clear the quiet line. */
  | { type: 'relative/dismiss' }
  | { type: 'relative/open'; view: RelativeOpenView }
  /** M8g: the Product dialog's ghost preview (cents of the products not in the field; null clears it). Runtime only. */
  | { type: 'product/preview'; cents: readonly number[] | null }
  /**
   * M8g: a subset product as a field. `pitches` are the distinct products as pitch text. `product/tab` opens a NEW Relative tab
   * (1/1 and the products) from any method and activates it; `product/replace` makes the active tab's field 1/1 and the products (a
   * non-Relative tab becomes Relative). Either way the subset becomes exactly the products. Over the 256-note limit, at the tab cap or
   * with inputs that do not build: nothing changes (a line in `relative.message`).
   */
  | { type: 'product/tab'; pitches: readonly string[] }
  | { type: 'product/replace'; pitches: readonly string[] }
  | { type: 'sel/toggle'; i: number; keepRoot?: boolean }
  | { type: 'sel/all' }
  | { type: 'sel/none' }
  | { type: 'sel/invert' }
  | { type: 'sel/set'; idx: readonly number[]; mode?: number }
  | { type: 'sel/join'; idx: readonly number[] }
  | { type: 'mode/set'; mode: number }
  | { type: 'mode/step'; by: number }
  | { type: 'pick/set'; patch: Partial<Tab['pick']> }
  | { type: 'pick/apply' }
  | { type: 'cmp/set'; patch: Partial<Tab['cmp']> }
  | { type: 'subset/add'; name?: string }
  | { type: 'subset/rename'; id: string; name: string }
  | { type: 'subset/delete'; id: string }
  | { type: 'subset/load'; id: string }
  | { type: 'lib/sync'; library: GenLibrary }
  | { type: 'preset/open'; owner: OwnerKey }
  | {
      type: 'preset/save';
      name: string;
      folder: string;
      copySubsets?: boolean;
      /** M5: the new preset's description (optional; cleaned, empty = none). */
      description?: string;
    }
  | { type: 'preset/rename'; id: string; name: string }
  /** M5: set a user preset's description; empty text removes it. */
  | { type: 'preset/describe'; id: string; description: string }
  | { type: 'preset/move'; id: string; folder: string }
  | { type: 'preset/delete'; id: string }
  | { type: 'preset/update' }
  /**
   * M5 folder records (`folderRecords.ts`): `path` is a user folder path under My presets. A refusal leaves the state as it
   * was except `refusal` (a plain sentence, cleared by the next library action, like the other library refusals). `rename`
   * takes the NEW FULL PATH.
   */
  | { type: 'folder/create'; path: string }
  | { type: 'folder/describe'; path: string; description: string }
  | { type: 'folder/delete'; path: string }
  | { type: 'folder/delete-tree'; path: string }
  | { type: 'folder/rename'; from: string; to: string }
  | { type: 'tab/link'; owner: OwnerKey | null }
  | { type: 'notice/undo' }
  | { type: 'notice/dismiss' }
  | { type: 'recent/push'; owner: OwnerKey }
  | { type: 'templates/set'; templates: ChordTemplate[] }
  /**
   * M7: add chord library entries to the templates, all or nothing (`addLibraryEntries`, in the active tab's repeat, up to
   * `MAX_TEMPLATES`). The outcome, added or refused with its sentence, is `templateNote`; a refusal changes nothing else.
   * M7c: a folding entry (two notes on one pitch in this repeat) is added too, stored as written; its sentence says the
   * finder skips it here.
   */
  | { type: 'templates/addLibrary'; entries: readonly LibraryEntry[] }
  | { type: 'hover'; i: number | null }
  | { type: 'pin'; i: number | null }
  | { type: 'pin/toggle'; i: number }
  | { type: 'chord/hover'; set: ReadonlySet<number> | null; pitches?: readonly number[] }
  | { type: 'chord/pick'; set: ReadonlySet<number> | null }
  | { type: 'preview'; idx: readonly number[] | null }
  | {
      type: 'sounding';
      idx: readonly number[];
      marks?: readonly number[];
      /** Sounding pitches (cents above 1/1) that match no field note. */
      ghosts?: readonly number[];
      /** Every sounding pitch as played. */
      pitches?: readonly SoundingPitch[];
      /** Shelf chord ids that sound. */
      chords?: readonly string[];
    }
  | { type: 'ui'; patch: Partial<UiSettings> }
  /** M7c (H-30): merges a patch into the chord library's filters (cleaned like stored ones); the same state when nothing changes. */
  | { type: 'lib/filters'; patch: Partial<LibFilters> }
  /** M7c: checks these library rows (each moves to the end; past 40 the oldest go). */
  | { type: 'lib/check'; keys: readonly string[] }
  /** M7c: unchecks every row. */
  | { type: 'lib/clearChecks' }
  /** M7c: opens or closes a library shape (`open` omitted toggles). */
  | { type: 'lib/open'; id: string; open?: boolean }
  /** M7c: the library's opened shapes become exactly these ids (Expand all passes the listed ones, Collapse all passes none). */
  | { type: 'lib/openSet'; ids: readonly string[] }
  /** M7c: what the ring compares a chord with. */
  | { type: 'lib/cmp'; cmp: LibCmp }
  /** Pairs panel Add pitch (M3, H-20): runs `addedPitchError` against the CURRENT subset; on any error or a duplicate the state is unchanged (the UI calls `checkAddedPitch` first to show the message). */
  | { type: 'pairs/addPitch'; text: string }
  /** Removes the added pitch at this index of `ui.pairsAdded`. */
  | { type: 'pairs/removePitch'; index: number }
  | { type: 'viz'; id: VizId; patch: Partial<VizSettings> }
  | { type: 'layout'; fn: (l: Layout) => Layout }
  | { type: 'shelf/stash'; stash: StashRequest }
  | { type: 'shelf/reload'; id: string }
  | ShelfAction
  | CompositeAction
  | PatternAction
  | RetAction;

/** What the UI hands `shelf/stash`: the exact pitches heard; everything else is read from the active tab and the settings. */
export interface StashRequest {
  pitches: Note[];
  template?: string | null;
  /** The chord root's degree in the active subset read from its mode root, when known. */
  rootDeg?: number | null;
  /** M9: the positional pattern when the chord is a positional one (`template` is then its display text). */
  pattern?: string | null;
  /** M8d: the positional tail line ("7 of 12-EDO · 400-300 c") when the chord is a positional one. */
  tail?: string | null;
  name?: string;
  /** ISO date-time (passed in so the reducer stays pure). */
  date: string;
}
