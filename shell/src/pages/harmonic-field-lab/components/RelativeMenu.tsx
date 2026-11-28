/**
 * M8b (redesign 3): the Relative pitches generator's picker is a MODAL in the middle of the window, opened by a click on a note of
 * the main ring (that note becomes the source). Its center is a COPY OF THE MAIN RING (`PitchRing` itself, with the field's notes
 * and the source note outlined), NOT turned (1/1 at 12 o'clock like the main ring); the hovered cell's ghost
 * dot is drawn on THIS ring (orange above, teal below), not on the main one. Round it, four ring places outward show four
 * consecutive rings of `relativeRingAt` (levels 1 to 3, then one ring per odd limit, split at 48 ratios; no end) from `ringStart`; keys 3
 * and 2 move one ring more complex or simpler. Each ratio is ONE cell (its whole annular sector). The direction comes
 * from Alt while the modal is open: not held = the ratio ABOVE the source note, held = BELOW it. A click adds the landing note
 * and the modal stays open. Clockwise is higher. The modal makes no sound.
 *
 * Size: the inner ring's circle is `INNER_RATIO` (1.15, never under 0.9) times the MAIN ring's circle, measured in pixels when the
 * modal opens (`mainPxPerUnit`). The bands start outside the inner ring's labels. If everything does not fit the window the bands
 * narrow first (to `MIN_BAND_FACTOR`), then the whole picture scales down uniformly (`layoutFor`).
 *
 * Layout (D8): a band spreads its cells evenly in pitch order, a small tick on its inner edge at the ratio's true angle, a tag with the ring's
 * label at its start edge. A ring writes its labels horizontally, or along the radius (never upside down) when a cell's arc is
 * under `RADIAL_BELOW_ARC_PX`.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@mantine/core';
import { listen, Terminator } from '../../../lib/core';
import {
  fmtRatio,
  isZeroMonzo,
  landingPitch,
  landingReadout,
  monzoLanding,
  monzoNote,
  mulNotes,
  oddLimit,
  parseInterval,
  reduceInto,
  monzoStep,
  nearRatios,
  noteText,
  parseTypedStep,
  primeRingIndex,
  relativeRingAt,
  type Direction,
  type MonzoExps,
  type Note,
  type RingRatio,
} from '../../../lib/harmonic-field';
import { SegmentedControl, Button } from '../../../ui';
import { keyId } from '../audio/keymap';
import { ARMED_DIGITS, type PreviewTarget } from '../audio/plan';
import { SHORTCUTS } from '../audio/shortcuts';
import { useLabDeveloperOptions } from '../state/developerOptions';
import { useHeCurve } from '../state/entropy';
import {
  FIRST_DOZEN_PRIMES,
  channelBounds,
  foldOctave,
  monzoCellNotes,
  monzoCellTints,
  monzoPaintedNote,
  largestPrimeOf,
  legendMarksOf,
  measuredNote,
  metricValue,
  primeColor,
  tintOf,
  usesRange,
  type IntervalTint,
  type TintContext,
} from '../state/intervalColor';
import { effectiveRadius, radiusFloor, radiusOrder, radiusValue } from '../state/nearRadius';
import { MAX_PINS, addPin, braKet, type PinKind } from '../state/pins';
import type { MonzoSplit } from '../state/primeSplit';
import {
  MONZO_CTL_H,
  MonzoPanel,
  MONZO_AREA_ROWS,
  monzoSummary,
  type MonzoView,
} from './MonzoPanel';
import { PinBar } from './PinBar';
import { PrimeFilterChips } from './PrimeFilterChips';
import { RelativeColorLegend } from './RelativeColorLegend';
import { RelativeColorControls, RelativeColorPanel } from './RelativeColorMenu';
import {
  BandCells,
  CellTints,
  MetaLayer,
  type CellHandlers,
  type MetaLayerProps,
} from './RelativeMenuLayers';
import {
  FULLSCREEN,
  HE_BAND_GAP,
  HE_BAND_H,
  INNER_RATIO,
  MENU_BAND_WIDTHS,
  MENU_GAP,
  MENU_PLACES,
  META_DEFAULTS,
  META_MAX_DOTS,
  META_RANGES,
  META_SETS_DEFAULTS,
  META_SWEEP,
  MIN_BAND_FACTOR,
  MIN_INNER_RATIO,
  PREF_BAND_FACTOR,
  RADIAL_BELOW_ARC_PX,
  annulus,
  centsStep,
  clampRingStart,
  largestPrime,
  layoutFor,
  metaDotPos,
  metaParentLinks,
  metaRadius,
  metaRange,
  metaScaleValue,
  navMove,
  polar,
  sectorPath,
  signedCents,
  spreadAngle,
  trueAngle,
  type BandMode,
  type MenuLayout,
  type MetaCenter,
  type MetaConnect,
  type MetaContext,
  type MetaDot,
  type MetaGeometry,
  type MetaScale,
  type MetaSets,
  type MetaSettings,
  type MetaZero,
  type RelativeHover,
  type RelativeMode,
} from './relativeMenuMath';
import { RING_PX_PER_UNIT, RING_R, RingDot } from './ringMarks';
import { PitchRing, type RingDotExtra, type RingOverlayArgs } from './RingStats';
import { Hint, Tip, noteHandlers, useLab } from './ui';
import { previewMonzo, shownMonzoOf, useLocalMonzo } from './useLocalMonzo';
import { useTiles } from './useTiles';
import classes from './relativeMenu.module.css';

export {
  FULLSCREEN,
  HE_BAND_GAP,
  HE_BAND_H,
  INNER_RATIO,
  MENU_BAND_WIDTHS,
  MENU_GAP,
  MENU_PLACES,
  META_DEFAULTS,
  META_MAX_DOTS,
  META_RANGES,
  META_SETS_DEFAULTS,
  META_SWEEP,
  MIN_BAND_FACTOR,
  MIN_INNER_RATIO,
  PREF_BAND_FACTOR,
  RADIAL_BELOW_ARC_PX,
  centsStep,
  clampRingStart,
  largestPrime,
  layoutFor,
  metaDotPos,
  metaParentLinks,
  metaRadius,
  metaRange,
  metaScaleValue,
  navMove,
  signedCents,
  spreadAngle,
  trueAngle,
  type BandMode,
  type MenuLayout,
  type MetaCenter,
  type MetaConnect,
  type MetaContext,
  type MetaDot,
  type MetaGeometry,
  type MetaLayerProps,
  type MetaScale,
  type MetaSets,
  type MetaSettings,
  type MetaZero,
  type RelativeHover,
  type RelativeMode,
};

/** True for a field where typing digits is typing (text-like inputs, text areas, selects, editable content). */
const isTypingTarget = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) {
    return false;
  }
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
    return true;
  }
  return (
    el.tagName === 'INPUT' &&
    !['radio', 'checkbox', 'button', 'range', 'submit'].includes((el as HTMLInputElement).type)
  );
};
/** The modal is never narrower than this (pixels): the footer's controls need the room. */
const MIN_BODY_W = 480;
/** The modal's horizontal padding (both sides, pixels; Mantine `xs`) plus a little slack. */
const MODAL_PAD_W = 24;
/** Room used by the modal's own chrome (title, footer, padding, margins), pixels. */
const CHROME_H = 175;
const CHROME_W = 40;
/** The label half-width used until the inner ring's own box is measured (SVG units). */
const FALLBACK_VB_HALF = 160;

/** Monzo mode: the strip rows are 12 to 18 px tall, the gap between the ring, strips and controls, and the smallest ring area. */
const MONZO_ROW_MIN = 12;
const MONZO_ROW_MAX = 24;
const MONZO_GAP = 6;
const MONZO_RING_MIN = 120;

const EMPTY_SET: ReadonlySet<number> = new Set<number>();

/** A small number box that keeps what is typed and commits (clamped) on blur or Enter. */
function MetaNum({
  label,
  value,
  min,
  max,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  const commit = () => {
    const n = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(n)) {
      onCommit(Math.min(max, Math.max(min, Math.round(n))));
    }
    setDraft(String(value));
  };
  return (
    <label className={classes.metaField}>
      <span>{label}</span>
      <input
        className={classes.metaInput}
        inputMode="numeric"
        value={draft}
        aria-label={label}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

/** The main ring's pixels per SVG unit: its svg box width over its viewBox width (the fallback when it has no size, as in a test). */
export function mainPxPerUnit(svg: Element | null): number {
  if (!svg) {
    return RING_PX_PER_UNIT;
  }
  const w = svg.getBoundingClientRect().width;
  const vb = Number((svg.getAttribute('viewBox') ?? '').split(/\s+/)[2]);
  return w > 0 && vb > 0 ? w / vb : RING_PX_PER_UNIT;
}

export interface RelativeModalProps {
  opened: boolean;
  /** The source note, its index in the field, the repeat. */
  from: Note;
  fromIdx: number;
  rep: Note;
  repC: number;
  /** The Developer ring step. */
  step: number;
  /** The main ring's pixels per unit, measured when the modal opened. */
  mainPpu: number;
  hover: RelativeHover | null;
  onHover: (h: RelativeHover | null) => void;
  /** A half was clicked (or Enter or Space on it). */
  onPick: (h: RelativeHover) => void;
  onRemove: () => void;
  /** Shift+click (Shift+Enter) on a field dot of the inner ring: that field note becomes the source. */
  onSource: (index: number) => void;
  /** Open straight on Near (the meta ring on 1/1, the Near button's settings): the main ring header's Near button. Read on mount only. */
  startNear?: boolean;
  onClose: () => void;
  /** The line under the picture: the hover readout, or the reason a click changed nothing. */
  line: string | null;
  /** How the bands are turned: 'from' = they start at the source note's angle on the inner ring, 'fixed' = unison at noon. */
  bandMode: BandMode;
  onBandMode: (m: BandMode) => void;
  /** Which group of the ring sequence is in place 1 (0 = 3-5, 7-9, 11-15, 17). Runtime only, kept by the page. */
  ringStart: number;
  onRingStart: (n: number) => void;
  /** M8c: Rings (the bands) or Monzo (strips or rows plus the typed box); runtime only, kept by the page. */
  mode: RelativeMode;
  onMode: (m: RelativeMode) => void;
  monzoView: MonzoView;
  onMonzoView: (v: MonzoView) => void;
  /**
   * M8p: the kept exponents (lab state) the picker opens with. The painted monzo then lives in the picker (`useLocalMonzo`) and is
   * handed back once, with `onMonzoCommit`, when the picker closes.
   */
  monzo: MonzoExps;
  onMonzoCommit: (monzo: MonzoExps) => void;
  /** The painted monzo changed (the page clears its stale message). */
  onMonzoTouch: () => void;
  /** Add a note by its text (the page dispatches `relative/add`). */
  onAdd: (text: string) => void;
  /** The state's quiet line (a refused or duplicate add), shown in the readout pill. */
  message: string | null;
  /** M8d: the meta ring's two settings sets, kept by the page (runtime only). Without them the modal keeps its own. */
  metaSets?: MetaSets;
  onMetaSets?: (s: MetaSets) => void;
}

export function RelativeModal({
  opened,
  from,
  fromIdx,
  rep,
  repC,
  step,
  mainPpu,
  hover,
  onHover,
  onPick,
  onRemove,
  onSource,
  startNear,
  onClose,
  line,
  bandMode,
  onBandMode,
  ringStart,
  onRingStart,
  mode,
  onMode,
  monzoView,
  onMonzoView,
  monzo: initialMonzo,
  onMonzoCommit,
  onMonzoTouch,
  onAdd: onAddProp,
  message,
  metaSets,
  onMetaSets,
}: RelativeModalProps) {
  const lab = useLab();
  // F21: every added note (Add, a typed step, a pin card) bumps this, so the Monzo shift buttons forget their frozen set
  const addEpoch = useRef(0);
  const onAdd = useCallback(
    (text: string) => {
      addEpoch.current += 1;
      onAddProp(text);
    },
    [onAddProp]
  );
  // M8p: the painted monzo is local to the picker (one drawn update per animation frame); the lab state gets it when this closes
  const {
    monzo,
    latest: monzoNow,
    set: setMonzoExp,
    reset: resetMonzo,
    hover: monzoHoverCell,
    setHover: setMonzoHover,
    stroke: monzoStroke,
    setStroke: setMonzoStroke,
  } = useLocalMonzo(initialMonzo, onMonzoCommit, onMonzoTouch);
  // M9e: the matrix cell under the pointer is a PREVIEW. K13: while Alt is held in Monzo the matrix SHOWS the inverse of the painted
  // monzo (`shownBase`: every exponent negated; the same object as `monzo` otherwise, so memos below depend on Alt only in Monzo).
  // `shownMonzo` (the preview built on `shownBase`, else `shownBase`) drives the landing ghost, the readout, the legend tick, holds
  // 1 / 4 / 5 and the pin; the matrix, its sparkline, header, Rows and cell tints read `shownBase`; Add reads the shown value at
  // the event. Only the store keeps the PAINTED `monzo` (the panel negates at its write boundary).
  const [alt, setAlt] = useState(false);
  const altRef = useRef(alt);
  altRef.current = alt;
  const invertMonzo = mode === 'monzo' && alt;
  const shownBase = useMemo(() => shownMonzoOf(monzo, invertMonzo), [monzo, invertMonzo]);
  const monzoPreview = useMemo(
    () => previewMonzo(shownBase, monzoHoverCell),
    [shownBase, monzoHoverCell]
  );
  const shownMonzo = monzoPreview ?? shownBase;
  const hoverCellRef = useRef(monzoHoverCell);
  hoverCellRef.current = monzoHoverCell;
  // the inner ring's field dots: click toggles the subset, Shift+click makes the note the source, right-click or Delete removes it
  // (never 1/1). The ring's own hover stays the source (`hover={fromIdx}`), so no hover handlers here.
  const innerDotProps = (i: number): RingDotExtra => {
    const isRef = Math.abs(lab.base.field[i]?.c ?? 0) < 1e-6;
    const own = noteHandlers(lab, i);
    const remove = () => {
      if (!isRef) {
        lab.dispatch({ type: 'relative/remove', index: i });
      }
    };
    return {
      // Shift+mousedown would extend the page's text selection over the ratio labels
      onMouseDown: (e) => {
        if (e.shiftKey) {
          e.preventDefault();
        }
      },
      onClick: (e) => (e.shiftKey ? onSource(i) : own.onClick(e)),
      onContextMenu: (e) => {
        e.preventDefault();
        remove();
      },
      onKeyDown: (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.shiftKey) {
          e.preventDefault();
          onSource(i);
        } else if (e.key === 'Delete') {
          e.preventDefault();
          remove();
        } else {
          own.onKeyDown(e);
        }
      },
    };
  };
  const isMonzo = mode === 'monzo';
  const modeRef = useRef(mode);
  modeRef.current = mode;
  // M8f pin bar: the ring list (Rings and Near) or the monzo list (Monzo); the card under the pointer in Monzo; the flash and message
  const pinKind: PinKind = mode === 'monzo' ? 'monzo' : 'ring';
  const pinList = lab.state.ui.pins[pinKind];
  const pinRef = useRef<() => void>(() => undefined);
  const [pinHover, setPinHover] = useState<string | null>(null);
  const [pinFlash, setPinFlash] = useState<{ text: string; n: number } | null>(null);
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  // a pin-bar drag in progress: Esc cancels the drag, it must not close the modal
  const [pinDrag, setPinDrag] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pinMsg) {
      return undefined;
    }
    const t = window.setTimeout(() => setPinMsg(null), 3000);
    return () => window.clearTimeout(t);
  }, [pinMsg]);
  // M8d meta ring: the center (a ratio or cents) it is open on, or null; the settings
  const [meta, setMeta] = useState<MetaCenter | null>(() => {
    if (!startNear) {
      return null;
    }
    const unison = parseTypedStep('1/1');
    return unison.ok ? { note: unison.ratio, text: unison.label } : null;
  });
  // which context opened it: the Near button (always 1/1) or a Ctrl+click / typed Near (that interval); each keeps its own settings
  const [metaCtx, setMetaCtx] = useState<MetaContext>('nearButton');
  const metaRef = useRef(meta);
  metaRef.current = meta;
  const [localSets, setLocalSets] = useState<MetaSets>(META_SETS_DEFAULTS);
  const mSets = metaSets ?? localSets;
  const mSet = mSets[metaCtx];
  const setMSet = (patch: Partial<MetaSettings>) => {
    (onMetaSets ?? setLocalSets)({ ...mSets, [metaCtx]: { ...mSet, ...patch } });
  };
  const openMeta = (ctx: MetaContext, center: MetaCenter) => {
    setMetaCtx(ctx);
    setMeta(center);
  };
  const start = clampRingStart(ringStart);
  // the four places: rings start .. start + 3 of the endless sequence (made on demand)
  const places = useMemo(
    () => Array.from({ length: MENU_PLACES }, (_, i) => relativeRingAt(step, start + i)),
    [step, start]
  );
  // stable across hovers (the memoized band cells compare it by identity)
  const rings = useMemo(() => places.map((g) => g.ratios), [places]);
  // direction: Alt NOT held = above, Alt held = below (tracked while the modal is open, reset when the window loses focus; a click reads its own altKey)
  // (`alt` itself is declared above, with the monzo)
  // M9d: holding ` (Backquote, by physical key) shows the opposite Measure (Step <-> Landing) while held; release or blur goes back
  const [measureFlip, setMeasureFlip] = useState(false);
  // the key handler below is set up once per opening: it reads the audio API through a ref, never a stale copy
  const audioRef = useRef(lab.audio);
  audioRef.current = lab.audio;
  const navRef = useRef({ start, step, set: onRingStart });
  navRef.current = { start, step, set: onRingStart };
  // Keys while the modal is open, in the CAPTURE phase so the page's own handlers (Alt+digit tabs, digit holds) never see them:
  // 2 / 3 move one ring, Shift+2 / 3 one prime ring, Ctrl+Shift+2 / 3 five prime rings. Alt only sets the direction: pressing or
  // releasing it alone must not open the browser menu, and Alt+digit must not switch tabs.
  useEffect(() => {
    if (!opened) {
      return undefined;
    }
    const onDown = (e: KeyboardEvent) => {
      setAlt(e.altKey);
      if (e.key === 'Alt') {
        e.preventDefault();
        return;
      }
      // M9d: momentary Step <-> Landing flip (a dead key on some layouts: the physical code still arrives)
      if (e.code === 'Backquote' && !e.ctrlKey && !e.metaKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        setMeasureFlip(true);
        return;
      }
      if (e.altKey && /^(Digit|Numpad)[1-9]$/.test(e.code)) {
        e.preventDefault();
        e.stopPropagation();
        // Alt is "below" here, not "switch tab": the page's hold handler ignores Alt+digit (it means tab there), so a hold key
        // pressed while Alt is already down starts its preview from here (release needs nothing: the page releases by key code)
        const digit = e.code.slice(-1);
        // only 1, 4 and 5 sound in the picker (a plain 2 or 3 plays nothing on a picker target either)
        if (
          !e.repeat &&
          !e.ctrlKey &&
          !e.metaKey &&
          !isTypingTarget(e.target) &&
          (digit === SHORTCUTS.holdOwn || ARMED_DIGITS[digit])
        ) {
          audioRef.current.holdPreview(keyId(e), digit);
        }
        return;
      }
      // M8f: = (or +, the same physical key) pins the hovered interval; it must not reach the page's Sketch stash
      if (
        (e.code === 'Equal' || e.code === 'NumpadAdd' || e.key === '=' || e.key === '+') &&
        !e.ctrlKey &&
        !e.metaKey &&
        // M9e K13: in Monzo, Alt+= pins the shown inverse; elsewhere Alt+= does nothing
        (!e.altKey || modeRef.current === 'monzo') &&
        !isTypingTarget(e.target)
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          pinRef.current();
        }
        return;
      }
      // the meta ring: Esc closes it (not the whole modal); the ring-step keys do nothing while it is open
      if (metaRef.current && modeRef.current === 'rings') {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setMeta(null);
          return;
        }
        if (navMove(e) && !isTypingTarget(e.target)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }
      const mv = navMove(e);
      if (!mv || modeRef.current === 'monzo' || isTypingTarget(e.target)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const { start: s, step: st, set } = navRef.current;
      const next = mv.prime ? primeRingIndex(st, s, mv.dir, mv.prime) : clampRingStart(s + mv.dir);
      if (next !== s) {
        set(next);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      setAlt(e.altKey);
      if (e.key === 'Alt') {
        e.preventDefault();
      }
      if (e.code === 'Backquote') {
        setMeasureFlip(false);
      }
    };
    const onBlur = () => {
      setAlt(false);
      setMeasureFlip(false);
    };
    const life = new Terminator();
    life.ownAll(
      listen(window, 'keydown', (e) => onDown(e as KeyboardEvent), true),
      listen(window, 'keyup', (e) => onUp(e as KeyboardEvent), true),
      listen(window, 'blur', onBlur)
    );
    return () => life.terminate();
  }, [opened]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [vbHalf, setVbHalf] = useState(FALLBACK_VB_HALF);
  // half the inner ring's own drawing (its labels reach that far), read from the rendered svg's viewBox ONCE when the modal opens
  // (that drawing grows and shrinks with the ghost dot and hover, which used to re-run the layout and resize the modal)
  const measured = useRef(false);
  useLayoutEffect(() => {
    if (measured.current) {
      return;
    }
    const vb = Number(
      (wrapRef.current?.querySelector('svg')?.getAttribute('viewBox') ?? '').split(/\s+/)[2]
    );
    if (vb > 0) {
      measured.current = true;
      setVbHalf(vb / 2);
    }
  });
  // the window's size, read when the modal opens and on a resize only
  const [win, setWin] = useState(() => ({
    w: typeof window === 'undefined' ? 1280 : window.innerWidth,
    h: typeof window === 'undefined' ? 900 : window.innerHeight,
  }));
  useEffect(() => {
    if (!opened) {
      return undefined;
    }
    const sub = listen(window, 'resize', () =>
      setWin({ w: window.innerWidth, h: window.innerHeight })
    );
    return () => sub.terminate();
  }, [opened]);
  const availR = Math.max(120, Math.min(win.w - CHROME_W, win.h - CHROME_H) / 2);
  const lay = useMemo(() => layoutFor(mainPpu, vbHalf, availR), [mainPpu, vbHalf, availR]);
  const { bands, half, scale } = lay;
  const C = half;
  const size = 2 * half * scale;
  // the modal and its body have explicit pixel sizes from this layout alone (never from the content)
  const bodyW = Math.max(size, MIN_BODY_W);
  // the bands' turn (degrees clockwise): 'from' starts them at the source note's angle on the inner ring (which is NOT turned: 1/1 stays at noon), so a cell's tick points where that ratio lands on it
  const bandRotationDeg =
    bandMode === 'from' && repC > 0 ? ((((from.c / repC) * 360) % 360) + 360) % 360 : 0;
  const rot = bandRotationDeg;
  const fromText = noteText(from);
  const isUnison = Math.abs(from.c) < 1e-6;
  // Monzo mode keeps the SAME body size: the ring copy shrinks into the top, the strip area (28 rows with the M9f split band) and the controls fill the rest
  const mGeo = useMemo(() => {
    const gaps = 2 * MONZO_GAP;
    const rowH = Math.max(
      MONZO_ROW_MIN,
      Math.min(
        MONZO_ROW_MAX,
        Math.floor((size - MONZO_CTL_H - gaps - MONZO_RING_MIN) / MONZO_AREA_ROWS)
      )
    );
    const ringArea = Math.max(MONZO_RING_MIN, size - MONZO_CTL_H - gaps - MONZO_AREA_ROWS * rowH);
    return { rowH, ringArea, ppu: Math.min(lay.ppu * scale, ringArea / (2 * vbHalf)) };
  }, [size, lay.ppu, scale, vbHalf]);
  // Monzo mode: the ghost follows the kept exponents (all 0 = on the source note itself)
  const mStep = useMemo(() => monzoStep(shownMonzo, rep), [shownMonzo, rep]);
  const mLanding = useMemo(() => monzoLanding(from, shownMonzo, rep), [from, shownMonzo, rep]);
  const mDir: Direction = mStep?.dir ?? 'above';
  // a hovered monzo card previews like the painted interval: from the source note times its exponents (Alt = divided, below)
  const pinNote = useMemo(
    () => (isMonzo && pinHover ? parseInterval(pinHover) : null),
    [isMonzo, pinHover]
  );
  const pinDir: Direction = alt ? 'below' : 'above';
  const pinLanding = useMemo(
    () => (pinNote ? reduceInto(mulNotes(from, pinNote, alt ? -1 : 1), rep) : null),
    [pinNote, from, rep, alt]
  );
  const [cell, setCell] = useState<RingRatio | null>(null);
  useEffect(() => {
    setCell(null);
    setPinHover(null);
  }, [mode]);
  // the readout pill in Monzo mode: the landing as for the rings, then the nonzero exponents
  const monzoLine = message
    ? message
    : pinHover && pinLanding
      ? landingReadout(braKet(pinHover) ?? pinHover, pinDir, from, pinLanding)
      : `${
          mStep
            ? landingReadout(noteText(mStep.ratio), mStep.dir, from, mLanding)
            : `${noteText(from)} (all 0)`
        } · ${monzoSummary(shownMonzo)}`;
  const onTyped = (text: string, d: Direction): string | null => {
    const r = parseTypedStep(text);
    if (!r.ok) {
      return r.message;
    }
    onAdd(noteText(landingPitch(from, r.ratio, d, rep)));
    return null;
  };
  const dir: Direction = alt ? 'below' : 'above';
  // where the hovered ratio sits in the bands (for the one tint path drawn over the memoized cells)
  const selCell = useMemo(() => {
    const r = hover?.ratio;
    if (!r) {
      return null;
    }
    for (let b = 0; b < rings.length; b++) {
      const i = rings[b].indexOf(r);
      if (i >= 0) {
        return { b, i };
      }
    }
    return null;
  }, [hover?.ratio, rings]);
  // M8c hover keys: the landing under the pointer (the ghost), reported up so holds 1 / 4 / 5 can sound it
  useEffect(() => {
    setMonzoHover(null);
  }, [mode, monzoView, setMonzoHover]);
  const pointLanding = useMemo(
    () =>
      isMonzo
        ? // M9f look 2 (human): off the matrix and the rows, holds 1 / 4 / 5 still sound the ghost (the painted, or Alt-shown, landing)
          (pinLanding ?? mLanding)
        : cell
          ? landingPitch(from, cell.note, dir, rep)
          : null,
    [isMonzo, mLanding, pinLanding, cell, from, dir, rep]
  );
  // The landing under the pointer is what holds 1 / 4 / 5 sound (1 = that pitch alone, 4 = the picked note and it, 5 = the whole
  // field and it; absolute pitches, like a library row's). The key carries the landing, the source and the field, so a held key
  // follows a change under a resting pointer. Owned here (not by the page) so a painted frame re-renders only the picker, and
  // read from the same value the matrix draws, so sound and picture change together.
  const audio = lab.audio;
  const lastTarget = useRef<PreviewTarget | null>(null);
  const fieldCents = lab.base.field.map((n) => n.c);
  const fieldSig = fieldCents.join(',');
  // M9d: hold 4 plays the interval the colors measure: Step = the source note and the landing; Landing (or ` held) = 1/1 and the
  // landing. The open view's Measure, flipped while ` is held (the same rule as `landingOn` below).
  const viewMeasure = (
    isMonzo
      ? lab.state.ui.relColor.monzo
      : meta !== null
        ? lab.state.ui.relColor.near
        : lab.state.ui.relColor.rings
  ).measure;
  const pairRefC = (viewMeasure === 'landing') !== measureFlip ? 0 : from.c;
  useEffect(() => {
    const prev = lastTarget.current;
    if (!pointLanding) {
      if (prev) {
        audio.clearPreviewTarget(prev);
        lastTarget.current = null;
      }
      return;
    }
    const l = pointLanding.c;
    const exact = fieldCents.some((c) => Math.abs(c - l) < 1e-6)
      ? [...fieldCents]
      : [...fieldCents, l].sort((a, b) => a - b);
    const next: PreviewTarget = {
      kind: 'pitches',
      key: `rel:${from.c}:${pairRefC}:${l}:${fieldSig}`,
      cents: [l],
      variants: { own: [l], rounded: [pairRefC, l], exact },
    };
    lastTarget.current = next;
    audio.setPreviewTarget(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fieldCents is rebuilt each render; fieldSig stands for it
  }, [pointLanding, from.c, pairRefC, fieldSig, audio]);
  useEffect(
    () => () => {
      if (lastTarget.current) {
        audio.clearPreviewTarget(lastTarget.current);
        lastTarget.current = null;
      }
    },
    [audio]
  );
  // the hovered cell and the direction together are the hover the ghost and the readout follow
  const onHoverRef = useRef(onHover);
  onHoverRef.current = onHover;
  useEffect(() => {
    onHoverRef.current(cell ? { ratio: cell, dir } : null);
  }, [cell, dir]);
  // the band cells' handlers: one stable object (so the memoized cells are not rebuilt on a hover), reading the latest callbacks
  const cellLatest = useRef({ openMeta, onPick });
  cellLatest.current = { openMeta, onPick };
  const cellOn = useMemo<CellHandlers>(
    () => ({
      enter: (ratio, altKey) => {
        setAlt(altKey);
        setCell(ratio);
      },
      leave: () => setCell(null),
      focus: (ratio) => setCell(ratio),
      click: (ratio, e) => {
        e.stopPropagation();
        setAlt(e.altKey);
        // Ctrl+click opens the meta ring on this ratio (adds nothing)
        if (e.ctrlKey) {
          cellLatest.current.openMeta('nearClick', { note: ratio.note, text: ratio.text });
          setCell(null);
          return;
        }
        cellLatest.current.onPick({ ratio, dir: e.altKey ? 'below' : 'above' });
      },
      key: (ratio, e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          cellLatest.current.onPick({ ratio, dir: e.altKey ? 'below' : 'above' });
        }
      },
    }),
    []
  );
  // The typed box's Near (or Ctrl+Enter): open the meta ring on what is typed (a ratio or cents); returns the message when refused
  const onNear = (text: string): string | null => {
    const r = parseTypedStep(text);
    if (!r.ok) {
      return r.message;
    }
    openMeta('nearClick', { note: r.ratio, text: r.label });
    onMode('rings');
    return null;
  };
  const metaOn = meta !== null && !isMonzo;
  // M8o Color menu + M9c channels: Hue, Brightness, range and octave (settings.v1), the lab-wide interval intensity (developer.v1) and the
  // scheme; in Near also the RADIUS of the dots. The tints are built per view (ring cells, Near dots, Monzo matrix cells) and handed
  // down as one memoized map or grid, so a hover (which changes none of these inputs) never rebuilds them and the memoized band cells
  // stay memoized.
  // the OPEN view's choice (D24: Rings, Near and Monzo each keep their own; ring pin cards follow the open view)
  const relColors = lab.state.ui.relColor;
  const relColor = isMonzo ? relColors.monzo : metaOn ? relColors.near : relColors.rings;
  const monzoOctave = isMonzo ? relColors.monzo.octave : 'exact';
  // M9d (H-41): what the measures read. Step: the cell's own interval. Landing: where it lands from 1/1 (`from` x step; Monzo honors its
  // Octave, the other views reduce into the repeat like a click). Null for Step, so the memos below change only with a real Landing.
  // The maps never depend on the hovered cell, only on the source, the repeat and the Octave.
  // holding ` flips it for as long as it is held (the saved setting is unchanged)
  const landingOn = (relColor.measure === 'landing') !== measureFlip;
  // G15: "Colors follow Alt" (Rings and Near; Monzo has none): while Alt is held the measures read the BELOW direction (Landing: source
  // / step; Step: the inverse step). `belowOn` is false whenever the setting is off, so with it off no memo below depends on Alt.
  const belowOn = !isMonzo && relColor.followAlt && alt;
  const measureOf = useMemo<((n: Note) => Note) | null>(
    () =>
      landingOn || belowOn
        ? (n) =>
            measuredNote(
              n,
              landingOn ? 'landing' : 'step',
              from,
              isMonzo ? monzoOctave : rep,
              belowOn ? 'below' : 'above'
            )
        : null,
    [landingOn, belowOn, from, rep, isMonzo, monzoOctave]
  );
  const [dev] = useLabDeveloperOptions();
  const { look, outline, scheme } = useTiles();
  const colorOn = relColor.hue !== 'off' || relColor.bright !== 'off';
  // M9: the entropy curve is asked for only while something here draws it (Entropy brightness or radius, or the Near overlay); the
  // picker re-renders only when a build finishes. The tint maps depend on the curve's identity, never on a hover.
  const entropyColor = relColor.bright === 'entropy' || relColor.hue === 'entropy';
  const entropyRadius = metaOn && relColors.near.radius === 'entropy';
  const he = useHeCurve(
    lab.state.ui.heBlur,
    dev.heLimit,
    entropyColor || entropyRadius || (metaOn && mSet.entropy)
  );
  const heSource = entropyColor || entropyRadius ? he.source : null;
  // M9c: the Near radius (Entropy waits for its curve: Tenney meanwhile, so the dots and the ring labels never mix two scales)
  const radius = effectiveRadius(relColors.near.radius, heSource !== null);
  const near = useMemo(
    () =>
      metaOn && meta
        ? nearRatios(meta.note, {
            spanC: mSet.spanC,
            oddCap: mSet.oddCap,
            order: radiusOrder(radius),
            max: META_MAX_DOTS,
            mask: mSet.mask,
          })
        : null,
    [metaOn, meta, mSet.spanC, mSet.oddCap, radius, mSet.mask]
  );
  // one RingRatio per dot (stable between renders, so hover can compare by identity)
  const dots = useMemo(
    () =>
      (near?.items ?? []).map((it) => ({
        ratio: { note: it.note, text: it.text, odd: it.odd } as RingRatio,
        offsetC: it.offsetC,
        v: measureOf
          ? (metricValue(radius, measureOf(it.note), heSource) ?? 0)
          : radiusValue(radius, it, heSource),
        prime: largestPrime(it.text),
        isCenter: meta !== null && it.text === meta.text && Math.abs(it.offsetC) < 1e-6,
      })),
    [near, meta, radius, heSource, measureOf]
  );
  const dotByRatio = useMemo(() => new Map(dots.map((d) => [d.ratio, d])), [dots]);
  const hoverDot = metaOn && cell ? (dotByRatio.get(cell) ?? null) : null;
  const hoverOffset = hoverDot ? hoverDot.offsetC : null;
  const monzoCells = useMemo(
    () => (isMonzo && colorOn ? monzoCellNotes(shownBase, monzoOctave) : null),
    [isMonzo, colorOn, shownBase, monzoOctave]
  );
  // the cells' notes as the measures read them (the landings when Landing), per view
  const measuredCells = useMemo(
    () => (monzoCells && measureOf ? monzoCells.map((col) => col.map(measureOf)) : monzoCells),
    [monzoCells, measureOf]
  );
  const measuredView = useMemo(
    () =>
      isMonzo
        ? (measuredCells?.flat() ?? [])
        : (metaOn ? dots.map((d) => d.ratio.note) : rings.flat().map((r) => r.note)).map((n) =>
            measureOf ? measureOf(n) : n
          ),
    [isMonzo, measuredCells, metaOn, dots, rings, measureOf]
  );
  // Fit to view: the min and max over the cells of the open view (ring cells, Near dots or Monzo matrix cells)
  const viewNotes = useMemo(
    () => (relColor.range !== 'fit' || !usesRange(relColor) ? [] : measuredView),
    [relColor.range, relColor.hue, relColor.bright, measuredView]
  );
  const tintCtx = useMemo<TintContext | null>(
    () =>
      colorOn && (!entropyColor || heSource)
        ? {
            hue: relColor.hue,
            bright: relColor.bright,
            he: heSource,
            intensity: dev.intervalIntensity,
            scheme,
            look,
            outline,
            repC,
            // each measure channel has its own bounds: Fit over the view, or Entropy's Fixed ones (F10)
            bounds: channelBounds(relColor.bright, relColor.range, viewNotes, heSource),
            hueBounds: channelBounds(relColor.hue, relColor.range, viewNotes, heSource),
          }
        : null,
    [
      colorOn,
      entropyColor,
      heSource,
      relColor.hue,
      relColor.bright,
      relColor.range,
      dev.intervalIntensity,
      scheme,
      look,
      outline,
      repC,
      viewNotes,
    ]
  );
  // D23 legend: the primes present in the open view (Prime) and the hovered interval's place on the legend. `legendMark` is rebuilt
  // only when the hovered interval (or the legend's own inputs) changes and the memoized legend alone redraws; the ring never does.
  const legendPrimes = useMemo(() => {
    if (relColor.hue !== 'prime') {
      return [];
    }
    const set = new Set<number>();
    for (const n of measuredView) {
      const p = largestPrimeOf(n);
      if (p !== null) {
        set.add(p);
      }
    }
    return [...set].sort((a, b) => a - b);
  }, [relColor.hue, measuredView]);
  const ringTints = useMemo(
    () =>
      tintCtx && !isMonzo && !metaOn
        ? new Map(
            rings.flat().flatMap((r) => {
              const t = tintOf(measureOf ? measureOf(r.note) : r.note, tintCtx);
              return t ? [[r, t] as const] : [];
            })
          )
        : null,
    [tintCtx, isMonzo, metaOn, rings, measureOf]
  );
  const dotTints = useMemo(
    () =>
      tintCtx && metaOn
        ? new Map(
            dots.flatMap((d) => {
              const t = tintOf(measureOf ? measureOf(d.ratio.note) : d.ratio.note, tintCtx);
              return t ? [[d.ratio, t] as const] : [];
            })
          )
        : null,
    [tintCtx, metaOn, dots, measureOf]
  );
  const cellTints = useMemo(
    () =>
      tintCtx && measuredCells
        ? monzoCellTints(measuredCells, {
            hue: tintCtx.hue,
            bright: tintCtx.bright,
            intensity: tintCtx.intensity,
            scheme: tintCtx.scheme,
            look: tintCtx.look,
            outline: tintCtx.outline,
            repC: tintCtx.repC,
            he: tintCtx.he,
            range: relColor.range,
          })
        : null,
    [tintCtx, measuredCells, relColor.range]
  );
  // the pin cards: the same tint as the interval's cell (a card's note is parsed once; Fit uses the open view's range)
  const pinNotes = useRef(new Map<string, ReturnType<typeof parseInterval>>());
  const pinTint = useCallback(
    (text: string): IntervalTint | null => {
      if (!tintCtx) {
        return null;
      }
      let n = pinNotes.current.get(text);
      if (n === undefined) {
        n = parseInterval(text);
        pinNotes.current.set(text, n);
      }
      if (!n) {
        return null;
      }
      const step = monzoOctave === 'reduced' ? foldOctave(n) : n;
      return tintOf(measureOf ? measureOf(step) : step, tintCtx);
    },
    [tintCtx, monzoOctave, measureOf]
  );
  // the Monzo landing mark: the painted interval's tint (a hovered monzo card shows its own)
  const landingTint =
    isMonzo && tintCtx
      ? pinNote
        ? pinTint(pinHover ?? '')
        : tintOf(
            measureOf
              ? measureOf(monzoPaintedNote(shownMonzo, monzoOctave))
              : monzoPaintedNote(shownMonzo, monzoOctave),
            tintCtx
          )
      : null;
  // the hovered interval on the legend: a ring cell, a Near dot or a ring pin card (`cell`), a hovered Monzo card, or in Monzo the
  // painted interval (hovering a matrix cell paints it, so the cell under the pointer IS the painted interval)
  const monzoHoverNote = useMemo(
    () =>
      !isMonzo || !colorOn
        ? null
        : pinNote
          ? monzoOctave === 'reduced'
            ? foldOctave(pinNote)
            : pinNote
          : monzoPaintedNote(shownMonzo, monzoOctave),
    [isMonzo, colorOn, pinNote, shownMonzo, monzoOctave]
  );
  // M9f (H-42): the interval the Monzo header splits is the one the colors measure now: the painted step (or the hover preview, or the
  // Alt inverse: all in `shownMonzo`), or its landing when Measure is Landing (or ` is held). Not tied to Color being on.
  const splitMonzo = useMemo(() => {
    if (!isMonzo) {
      return null;
    }
    const step = pinNote
      ? monzoOctave === 'reduced'
        ? foldOctave(pinNote)
        : pinNote
      : monzoPaintedNote(shownMonzo, monzoOctave);
    return (measureOf ? measureOf(step) : step).m;
  }, [isMonzo, pinNote, shownMonzo, monzoOctave, measureOf]);
  const monzoSplit = lab.state.ui.monzoSplit;
  const onSplitSetting = useCallback(
    (patch: Partial<MonzoSplit>) =>
      lab.dispatch({ type: 'ui', patch: { monzoSplit: { ...monzoSplit, ...patch } } }),
    [lab, monzoSplit]
  );
  const hoverStep = isMonzo ? monzoHoverNote : (cell?.note ?? null);
  // the landing is rebuilt only when the hovered note (or the source) changes, so the legend mark below stays memoized
  const hoverNote = useMemo(
    () => (hoverStep && measureOf ? measureOf(hoverStep) : hoverStep),
    [hoverStep, measureOf]
  );
  const legendBounds = tintCtx?.bounds ?? null;
  const legendHueBounds = tintCtx?.hueBounds ?? null;
  const legendMark = useMemo(
    () =>
      hoverNote && colorOn
        ? legendMarksOf(
            relColor.hue,
            relColor.bright,
            hoverNote,
            legendBounds,
            repC,
            heSource,
            legendHueBounds
          )
        : null,
    // the note is read through its identity: a ring cell and a parsed card keep theirs, the painted note is rebuilt per monzo
    [
      hoverNote,
      colorOn,
      relColor.hue,
      relColor.bright,
      legendBounds,
      legendHueBounds,
      repC,
      heSource,
    ]
  );
  const legend = (
    <RelativeColorLegend
      hue={relColor.hue}
      bright={relColor.bright}
      bounds={legendBounds}
      hueBounds={legendHueBounds}
      intensity={dev.intervalIntensity}
      look={look}
      outline={outline}
      scheme={scheme}
      primes={legendPrimes}
      mark={legendMark}
      building={(entropyColor || entropyRadius) && he.building}
    />
  );
  const overlay = useMemo(
    () =>
      function GhostOverlay(a: RingOverlayArgs) {
        return (
          <RelativeGhost
            at={a.at}
            k={a.k}
            from={from}
            rep={rep}
            hover={hover}
            landing={
              isMonzo
                ? pinLanding
                  ? { note: pinLanding, dir: pinDir }
                  : { note: mLanding, dir: mDir }
                : undefined
            }
            tint={landingTint?.mark}
          />
        );
      },
    [from, rep, hover, isMonzo, mLanding, mDir, pinLanding, pinDir, landingTint?.mark]
  );
  const baseLine =
    metaOn && meta && hoverOffset !== null && line && !message
      ? `${line} · ${signedCents(hoverOffset, meta.note.m ? 1 : 2)} from ${meta.text}`
      : line;
  // M9d: which interval is measured, "6/5 step" or "3/2 from 1/1" (only while a color channel is on). It follows the direction
  // (Alt = below) like the sound does: Landing reads the same landing hold 4 plays (source 5/4, cell 5/4: 25/16 above, 1/1 below).
  const landingText = pointLanding ? noteText(pointLanding) : null;
  const readoutLine =
    baseLine && cell && colorOn && !message
      ? `${baseLine} · ${
          measureOf && landingOn
            ? `${landingText ?? noteText(measureOf(cell.note))} from 1/1`
            : `${cell.text} step${dir === 'below' ? ' down' : ''}`
        }`
      : baseLine;
  const rMin = bands[0][0] + 4;
  // the dots' outer radius leaves room outside it for the cents labels
  const rMax = bands[bands.length - 1][1] - 16;
  const { lo, hi } = useMemo(() => metaRange(dots), [dots]);
  const floor = radiusFloor(radius, heSource, lo, hi);
  // offset 0 at noon, or at the true angle of the pitch the center interval adds (Alt = below mirrors the window)
  const atLanding = mSet.zero === 'landing' && meta !== null;
  const zero = atLanding ? trueAngle(landingPitch(from, meta.note, dir, rep).c, repC) : 0;
  const sign: 1 | -1 = atLanding && dir === 'below' ? -1 : 1;
  // stable callbacks for the memoized meta layer (the latest pick handler is read through a ref)
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  // M8f pin bar: pin the hovered interval (the key), and what a card does on hover, leave and click
  const cellRef = useRef(cell);
  cellRef.current = cell;
  const pinHoverRef = useRef(pinHover);
  pinHoverRef.current = pinHover;
  const labRef = useRef(lab);
  labRef.current = lab;
  // one RingRatio per pinned text (kept, so the hover compares by identity as for the band cells)
  const pinRatios = useRef(new Map<string, RingRatio>());
  const ringOfPin = (text: string): RingRatio | null => {
    const kept = pinRatios.current.get(text);
    if (kept) {
      return kept;
    }
    const note = parseInterval(text);
    if (!note || !note.m) {
      return null;
    }
    const r: RingRatio = { note, text, odd: Number(oddLimit(note) ?? 1n) };
    pinRatios.current.set(text, r);
    return r;
  };
  const setPins = (kind: PinKind, next: string[]) => {
    const l = labRef.current;
    l.dispatch({ type: 'ui', patch: { pins: { ...l.state.ui.pins, [kind]: next } } });
  };
  pinRef.current = () => {
    const kind: PinKind = modeRef.current === 'monzo' ? 'monzo' : 'ring';
    let text: string | null = null;
    if (kind === 'monzo') {
      // M9e: the previewed interval when a matrix cell is hovered, else the painted one
      const base = shownMonzoOf(monzoNow.current, altRef.current);
      const m = previewMonzo(base, hoverCellRef.current) ?? base;
      text = pinHoverRef.current ?? (isZeroMonzo(m) ? null : fmtRatio(monzoNote(m)));
      if (!text) {
        setPinMsg('Paint an interval first: every exponent is 0.');
        return;
      }
    } else {
      const c = cellRef.current;
      if (!c) {
        setPinMsg('Point at an interval first, then press =.');
        return;
      }
      if (!c.note.m) {
        setPinMsg('Only exact ratios can be pinned.');
        return;
      }
      text = fmtRatio(c.note);
    }
    const r = addPin(labRef.current.state.ui.pins[kind], text);
    if (r.result === 'added') {
      setPins(kind, r.list);
      setPinMsg(null);
    } else if (r.result === 'duplicate') {
      const t = text;
      setPinFlash((f) => ({ text: t, n: (f?.n ?? 0) + 1 }));
      setPinMsg(null);
    } else {
      setPinMsg(`The ${kind} pin list is full (${MAX_PINS}). Remove one to pin another.`);
    }
  };
  const onPinEnter = (text: string, altKey: boolean) => {
    setAlt(altKey);
    if (modeRef.current === 'monzo') {
      setPinHover(text);
    } else {
      const r = ringOfPin(text);
      if (r) {
        setCell(r);
      }
    }
  };
  const onPinLeave = () => {
    if (modeRef.current === 'monzo') {
      setPinHover(null);
    } else {
      setCell(null);
    }
  };
  const onPinAdd = (text: string, altKey: boolean) => {
    setAlt(altKey);
    if (modeRef.current === 'monzo') {
      const n = parseInterval(text);
      if (n) {
        onAdd(noteText(reduceInto(mulNotes(from, n, altKey ? -1 : 1), rep)));
      }
    } else {
      const r = ringOfPin(text);
      if (r) {
        onPickRef.current({ ratio: r, dir: altKey ? 'below' : 'above' });
      }
    }
  };
  // a card that is gone (removed, row or list cleared) must not leave its preview behind
  useEffect(() => {
    setPinHover(null);
    const c = cellRef.current;
    if (c && pinRatios.current.get(c.text) === c) {
      setCell(null);
    }
  }, [pinList.length]);
  const onDotEnter = useCallback((ratio: RingRatio, altKey?: boolean) => {
    if (altKey !== undefined) {
      setAlt(altKey);
    }
    setCell(ratio);
  }, []);
  const onDotLeave = useCallback(() => setCell(null), []);
  const onDotClick = useCallback((ratio: RingRatio, altKey: boolean) => {
    setAlt(altKey);
    onPickRef.current({ ratio, dir: altKey ? 'below' : 'above' });
  }, []);
  const onDotKey = useCallback(
    (ratio: RingRatio, e: { key: string; altKey: boolean; preventDefault: () => void }) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onPickRef.current({ ratio, dir: e.altKey ? 'below' : 'above' });
      }
    },
    []
  );
  const onSurfaceClick = useCallback((ctrlKey: boolean) => {
    if (ctrlKey) {
      setMeta(null);
    }
  }, []);
  const showLegend = mSet.connect === 'prime' && relColor.hue !== 'prime';
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      // Mantine's own Esc listener is a window capture listener registered before ours, so stopping the event cannot reach it:
      // while the meta ring is open, Esc belongs to the meta ring (back to the rings) and the Modal must not close on it
      closeOnEscape={!metaOn && !pinDrag && !monzoStroke}
      fullScreen={FULLSCREEN}
      centered
      size={bodyW + MODAL_PAD_W}
      padding="xs"
      title={`From ${fromText}`}
      transitionProps={{ duration: 0 }}
    >
      <div
        ref={bodyRef}
        className={classes.modalBody}
        data-relative-menu=""
        data-testid="relative-menu"
        style={{ width: size, height: size }}
      >
        <div
          ref={wrapRef}
          className={classes.ringWrap}
          data-testid="relative-ring"
          style={isMonzo ? { top: mGeo.ringArea / 2 } : undefined}
        >
          <PitchRing
            view="chromatic"
            steps={12}
            radius={RING_R}
            pxPerUnit={isMonzo ? mGeo.ppu : lay.ppu * scale}
            hover={fromIdx}
            chord={EMPTY_SET}
            sounding={EMPTY_SET}
            ghosts={[]}
            dotProps={innerDotProps}
            overlay={overlay}
            ariaLabel={`Copy of the pitch circle, ${fromText} at the top`}
          />
        </div>
        {isMonzo && (
          <MonzoPanel
            view={monzoView}
            onView={onMonzoView}
            monzo={shownBase}
            inverted={invertMonzo}
            onMonzo={setMonzoExp}
            onReset={resetMonzo}
            hover={monzoHoverCell}
            onHover={setMonzoHover}
            onStroke={setMonzoStroke}
            // Add (button, Enter, double-click) adds what has been painted NOW (a frame ahead of the drawn landing), as SHOWN: the
            // inverse when Alt is held (K14; the event's own Alt flag, else the tracked one)
            onAddMonzo={(altKey) =>
              onAdd(
                noteText(
                  monzoLanding(from, shownMonzoOf(monzoNow.current, altKey ?? altRef.current), rep)
                )
              )
            }
            onTyped={onTyped}
            onNear={onNear}
            width={size}
            rowH={mGeo.rowH}
            cellTints={cellTints}
            splitMonzo={splitMonzo}
            splitSetting={monzoSplit}
            splitLanding={measureOf != null}
            onSplitSetting={onSplitSetting}
            freezeEpoch={addEpoch}
          />
        )}
        <svg
          className={classes.svg}
          style={isMonzo ? { display: 'none' } : undefined}
          width={size}
          height={size}
          viewBox={`0 0 ${2 * half} ${2 * half}`}
          role="group"
          aria-label={`Relative pitches menu for ${fromText}`}
          data-band-rotation={rot}
          data-meta={metaOn ? 'true' : undefined}
          // a settings box left focused would swallow the hold keys (typing): pointing at the picture takes the focus back
          // (the box commits on blur, as when clicking away)
          onPointerEnter={() => {
            const el = document.activeElement;
            if (el instanceof HTMLElement && isTypingTarget(el)) {
              el.blur();
            }
          }}
        >
          {bands.map(([ri, ro], b) => (
            <path key={b} className={classes.band} d={annulus(C, ri, ro)} fillRule="evenodd" />
          ))}
          {/* M8o: the Color menu's tinted fill of each ring cell, under the dividers and labels */}
          {ringTints && <CellTints rings={rings} bands={bands} C={C} rot={rot} tints={ringTints} />}
          {/* a radial divider at each boundary between neighboring cells, so every ratio reads as its own cell */}
          {rings.map((band, b) =>
            band.map((ratio, i) => {
              const [ri, ro] = bands[b];
              const a = polar(C, ri, (i / band.length) * 360 + rot);
              const e = polar(C, ro, (i / band.length) * 360 + rot);
              return (
                <line
                  key={`e${b}-${ratio.text}`}
                  className={classes.cellEdge}
                  x1={a.x}
                  y1={a.y}
                  x2={e.x}
                  y2={e.y}
                />
              );
            })
          )}
          {/* each ring's tag sits ON its start boundary (where the pitch begins rising clockwise), with a heavier edge there */}
          {places.map((g, b) => {
            const [ri, ro] = bands[b];
            const a = polar(C, ri, rot);
            const e = polar(C, ro, rot);
            const t = polar(C, (ri + ro) / 2, rot);
            return (
              <g key={`s${b}-${g.key}`} data-testid="relative-ring-tag" data-ring={g.label}>
                <line className={classes.startEdge} x1={a.x} y1={a.y} x2={e.x} y2={e.y} />
                <text
                  className={classes.tag}
                  x={t.x}
                  y={t.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {g.label}
                </text>
              </g>
            );
          })}
          <BandCells
            rings={rings}
            bands={bands}
            C={C}
            rot={rot}
            scale={scale}
            repC={repC}
            on={cellOn}
            tints={ringTints}
          />
          {/* the hovered (or key-stepped) cell's tint: one path on top, so a hover redraws only this */}
          {selCell && (
            <path
              className={classes.halfSel}
              d={sectorPath(
                C,
                bands[selCell.b][0],
                bands[selCell.b][1],
                (selCell.i / rings[selCell.b].length) * 360 + rot,
                ((selCell.i + 1) / rings[selCell.b].length) * 360 + rot
              )}
              data-testid="relative-half-selected"
              data-ratio={rings[selCell.b][selCell.i].text}
              data-dir={dir}
            />
          )}
          {metaOn && meta && (
            <MetaLayer
              C={C}
              bands={bands}
              rMin={rMin}
              rMax={rMax}
              lo={lo}
              hi={hi}
              floor={floor}
              zero={zero}
              sign={sign}
              mSet={mSet}
              radius={radius}
              he={heSource}
              meta={meta}
              dots={dots}
              onDotEnter={onDotEnter}
              onDotLeave={onDotLeave}
              onDotClick={onDotClick}
              onDotKey={onDotKey}
              onSurfaceClick={onSurfaceClick}
              hoverText={mSet.connect === 'parents' && cell ? cell.text : null}
              dotTints={dotTints}
              heCurve={metaOn && mSet.entropy ? he.curve : null}
              measureOf={measureOf}
              curveLanding={landingOn}
              curveBelow={belowOn}
              fromC={from.c}
            />
          )}
          {/* the hovered dot's highlight: one circle above the memoized layer (the layer itself never re-renders on hover) */}
          {metaOn &&
            meta &&
            hoverDot &&
            (() => {
              const p = metaDotPos(
                {
                  measure: radius,
                  he: heSource,
                  scale: mSet.scale,
                  C,
                  rMin,
                  rMax,
                  lo,
                  hi,
                  floor,
                  zero,
                  sign,
                  arc: mSet.arc,
                  spanC: mSet.spanC,
                },
                hoverDot
              );
              return (
                <circle
                  className={classes.metaHighlight}
                  data-testid="relative-meta-highlight"
                  data-dir={dir}
                  cx={p.x}
                  cy={p.y}
                  r={6}
                />
              );
            })()}
        </svg>
        {!metaOn && <RelativeColorPanel monzo={isMonzo} legend={legend} />}
        {metaOn && meta && (
          <div className={classes.metaPanel} data-testid="relative-meta-panel">
            <Button
              size="compact-xs"
              variant="default"
              data-testid="relative-meta-back"
              onClick={() => setMeta(null)}
            >
              Back to rings
            </Button>
            <div className={classes.metaTitle}>Near {meta.text}</div>
            <SegmentedControl
              size="xs"
              aria-label="Radius scale"
              title="Scale: Linear (radius by the Radius value), Log (by its log), Even (for Tenney by the count-like size, square root of n x d, so the dots spread evenly; the other Radius values have no count-like size, so Even is Linear)"
              value={mSet.scale}
              onChange={(v) =>
                setMSet({ scale: v === 'linear' ? 'linear' : v === 'log' ? 'log' : 'even' })
              }
              data={[
                { value: 'linear', label: 'Linear' },
                { value: 'log', label: 'Log' },
                { value: 'even', label: 'Even' },
              ]}
            />
            <SegmentedControl
              size="xs"
              aria-label="Where 0 c sits"
              title="Noon, or the true angle of the pitch it adds (with Span 1200 and Arc 360 every dot sits at its true pitch)"
              value={mSet.zero}
              onChange={(v) => setMSet({ zero: v === 'landing' ? 'landing' : 'noon' })}
              data={[
                { value: 'noon', label: '0 at noon' },
                { value: 'landing', label: '0 at pitch' },
              ]}
            />
            <MetaNum
              label="Span (c)"
              value={mSet.spanC}
              min={META_RANGES.spanC[0]}
              max={META_RANGES.spanC[1]}
              onCommit={(n) => setMSet({ spanC: n })}
            />
            <MetaNum
              label="Ceiling (odd)"
              value={mSet.oddCap}
              min={META_RANGES.oddCap[0]}
              max={META_RANGES.oddCap[1]}
              onCommit={(n) => setMSet({ oddCap: n })}
            />
            <div className={classes.metaPrimes} data-active={mSet.mask.some((on) => !on)}>
              <PrimeFilterChips
                mask={mSet.mask}
                onToggle={(slot) =>
                  setMSet({ mask: mSet.mask.map((on, i) => (i === slot ? !on : on)) })
                }
                onAll={(on) => setMSet({ mask: mSet.mask.map(() => on) })}
              />
            </div>
            <MetaNum
              label="Arc (deg)"
              value={mSet.arc}
              min={META_RANGES.arc[0]}
              max={META_RANGES.arc[1]}
              onCommit={(n) => setMSet({ arc: n })}
            />
            <SegmentedControl
              size="xs"
              aria-label="Connect the dots"
              title="Connect: Off, Order (one zigzag by complexity), By prime (one thread per largest prime), Parents (hover a dot to see its whole Stern-Brocot ancestry: each step is joined to its two simpler parents; dashed to a ghost dot where a parent would be but is filtered out)"
              value={mSet.connect}
              onChange={(v) =>
                setMSet({
                  connect:
                    v === 'off'
                      ? 'off'
                      : v === 'prime'
                        ? 'prime'
                        : v === 'parents'
                          ? 'parents'
                          : 'order',
                })
              }
              data={[
                { value: 'off', label: 'Off' },
                { value: 'order', label: 'Order' },
                { value: 'prime', label: 'By prime' },
                { value: 'parents', label: 'Parents' },
              ]}
            />
            <RelativeColorControls monzo={false} near legend={legend} />
            <Hint label="Faint circles at round complexity values">
              <label className={classes.metaCheck}>
                <input
                  type="checkbox"
                  checked={mSet.rings}
                  onChange={(e) => setMSet({ rings: e.currentTarget.checked })}
                />
                Complexity rings
              </label>
            </Hint>
            <Hint label="Spokes at round cent offsets">
              <label className={classes.metaCheck}>
                <input
                  type="checkbox"
                  checked={mSet.cents}
                  onChange={(e) => setMSet({ cents: e.currentTarget.checked })}
                />
                Cents lines
              </label>
            </Hint>
            <Tip k="heNear" as="control" block>
              <label className={classes.metaCheck}>
                <input
                  type="checkbox"
                  data-testid="relative-meta-entropy-check"
                  checked={mSet.entropy}
                  onChange={(e) => setMSet({ entropy: e.currentTarget.checked })}
                />
                Entropy curve
              </label>
            </Tip>
            {mSet.entropy && he.building && (
              <div className={classes.metaNote}>Building entropy…</div>
            )}
            {showLegend && (
              <div className={classes.metaLegend} data-testid="relative-meta-legend">
                {FIRST_DOZEN_PRIMES.map((p) => (
                  <span key={p}>
                    <span className={classes.metaSwatch} style={{ background: primeColor(p) }} />
                    {p}
                  </span>
                ))}
                <span className={classes.metaLegendNote}>
                  43+ repeat the hues, fainter per dozen
                </span>
              </div>
            )}
            <div className={classes.metaNote}>
              {near && near.total > near.items.length
                ? `Showing ${near.items.length} of ${near.total}`
                : `${near?.total ?? 0} ratios`}
            </div>
          </div>
        )}
      </div>
      {/* the footer is three rows of a fixed height and width (nothing wraps, nothing unmounts), so it never resizes the modal */}
      <div className={classes.footer} style={{ width: bodyW }}>
        <div className={classes.footRow}>
          <SegmentedControl
            size="xs"
            aria-label="Bands start at"
            value={bandMode}
            disabled={isMonzo}
            onChange={(v) => onBandMode(v === 'fixed' ? 'fixed' : 'from')}
            data={[
              { value: 'from', label: 'Bands: From note' },
              { value: 'fixed', label: 'Fixed' },
            ]}
          />
          <SegmentedControl
            size="xs"
            aria-label="Picker style"
            value={metaOn ? 'near' : mode}
            onChange={(v) => {
              if (v === 'near') {
                // the meta ring on 1/1 (everything near the clicked note itself), with the Near button's settings
                const unison = parseTypedStep('1/1');
                onMode('rings');
                if (unison.ok) {
                  openMeta('nearButton', { note: unison.ratio, text: unison.label });
                }
                return;
              }
              setMeta(null);
              onMode(v === 'monzo' ? 'monzo' : 'rings');
            }}
            data={[
              { value: 'rings', label: 'Rings' },
              { value: 'near', label: 'Near' },
              { value: 'monzo', label: 'Monzo' },
            ]}
          />
          <div className={classes.dirHint} data-testid="relative-dir" data-dir={dir}>
            {isMonzo ? 'Negative = below' : alt ? 'Below' : 'Above · hold Alt'}
          </div>
          {/* 1/1 always stays (the reference), so its modal has no Remove button; the slot keeps its space */}
          <div className={classes.removeSlot}>
            {!isUnison && (
              <Button
                size="compact-xs"
                variant="default"
                color="red"
                data-testid="relative-remove"
                onClick={onRemove}
              >
                Remove this note
              </Button>
            )}
          </div>
        </div>
        <div className={classes.footLine} data-testid="relative-rings">
          {isMonzo
            ? 'Hover to preview · click or drag to paint · Ctrl line · double-click or Enter to add · hold Alt for the inverse · hold 1 / 4 / 5 to hear'
            : metaOn
              ? 'Esc: back to rings · click a dot to add (Alt: below) · hold 1/4/5 to hear'
              : `Rings ${places.map((g) => g.label).join(' · ')} · 2/3 ring, Shift prime, Ctrl+Shift 5 · Ctrl+click: near ratios · inner dot: click subset, Shift from it, right-click remove · hold 1/4/5 to hear`}
        </div>
        <div className={classes.line} data-testid="relative-line" aria-live="polite">
          {isMonzo ? monzoLine : readoutLine}
        </div>
      </div>
      <PinBar
        kind={pinKind}
        list={pinList}
        max={MAX_PINS}
        onList={(next) => setPins(pinKind, next)}
        onEnter={onPinEnter}
        onLeave={onPinLeave}
        onAdd={onPinAdd}
        flash={pinFlash}
        message={pinMsg}
        anchorRef={bodyRef}
        onDragActive={setPinDrag}
        tintOf={pinTint}
      />
    </Modal>
  );
}

export interface RelativeGhostProps {
  /** The point at pitch `c` on the ring (the overlay's `at`) and the marks scale. */
  at: (c: number) => { x: number; y: number };
  k: number;
  from: Note;
  rep: Note;
  hover: RelativeHover | null;
  /** Monzo mode: the landing note and tone to draw instead of the hovered half's. */
  landing?: { note: Note; dir: Direction };
  /** M8o: the landing mark's fill (the Color menu's tint of the painted interval); absent: the plain dashed mark. */
  tint?: string;
}

/** The ghost dot on the inner ring at the landing pitch of the hovered half (orange above, teal below). */
export function RelativeGhost({ at, k, from, rep, hover, landing, tint }: RelativeGhostProps) {
  const ghost =
    landing ??
    (hover ? { note: landingPitch(from, hover.ratio.note, hover.dir, rep), dir: hover.dir } : null);
  const p = ghost ? at(ghost.note.c) : null;
  if (!p || !ghost) {
    return null;
  }
  return (
    <RingDot
      kind="ghost"
      tone={ghost.dir}
      scale={k}
      cx={p.x}
      cy={p.y}
      data-testid="relative-ghost"
      pointerEvents="none"
      style={landing && tint ? { fill: tint } : undefined}
    />
  );
}
