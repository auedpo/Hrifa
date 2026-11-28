import {
  DEFAULT_TEMPLATES,
  EPS,
  HE_BLUR_DEFAULT,
  RELATIVE_MAX_NOTES,
  SCALE_LIBRARY,
  addProductNotes,
  addedPitchError,
  carrySelection,
  compositeNotes,
  fmtRatio,
  melakarta,
  mergeComposite,
  mod,
  nearestEdSubset,
  nearestScaleSubset,
  noteText,
  oddLimitSubset,
  pitchPlace,
  productTooMany,
  readNoteText,
  reduceInto,
  resolveSubset,
  scaleTargets,
  scaleTargetsLabeled,
  zeroMonzo,
  type Note,
} from '../../../lib/harmonic-field';
import { defaultReverb } from '../audio/reverb';
import { cloneSource, emptyShelf } from './chordShelf';
import { compositesReduce, emptyComposites } from './composites';
import {
  autoName,
  defaultGen,
  genFromPreset,
  genKey,
  generateField,
  presetByName,
  type CompositeSnap,
  type GenSpec,
  type Method,
} from './generate';
import {
  cleanName,
  emptyLibrary,
  ownerGen,
  ownerOfTab,
  pushRecent,
  type OwnerKey,
} from './generatorLibrary';
import { REL_COLOR_DEFAULT } from './intervalColor';
import { REACH_DEFAULT } from './jiReach';
import {
  DEFAULT_BASE_HZ,
  DEFAULT_PRESET,
  DEFAULT_TOL,
  MAX_TABS,
  PICK_ODD,
  type LabState,
  type Tab,
  type UiSettings,
} from './labTypes';
import { DEFAULT_LAYOUT } from './layout';
import { defaultLibFilters } from './libraryState';
import { defaultPatterns } from './patterns';
import { emptyPins } from './pins';
import { MONZO_SPLIT_DEFAULT } from './primeSplit';
import { initialRetuner } from './retuner';
import { defaultSettings as defaultVizSettings } from './vizState';

export { cleanName };

export function defaultUi(): UiSettings {
  return {
    panel: 'chords',
    dockOpen: true,
    tol: DEFAULT_TOL,
    ringView: 'chromatic',
    ringSteps: 12,
    ringGen: '3/2',
    viz: defaultVizSettings(),
    wave: 'sine',
    baseHz: DEFAULT_BASE_HZ,
    volume: 0.5,
    modeAtBase: true,
    scalePreview: 'up',
    modePlayback: 'parallel',
    savedAll: false,
    keyboardMode: 'notes',
    linkedMelody: false,
    linkedRoot: null,
    positionalPattern: null,
    positionalOrder: 'smoothest',
    folds: {},
    groupShapes: true,
    chordSort: 'default',
    chordSortReverse: false,
    pairsColor: 'off',
    relBands: 'from',
    pins: emptyPins(),
    relColor: { ...REL_COLOR_DEFAULT },
    monzoSplit: { ...MONZO_SPLIT_DEFAULT },
    heBlur: HE_BLUR_DEFAULT,
    reach: { ...REACH_DEFAULT },
    pairsAdded: [],
    libFilters: defaultLibFilters(),
    libChecked: [],
    libOpen: [],
    libCmp: 'field',
    libSplit: 36,
    libSort: null,
    reverb: defaultReverb(),
  };
}

const num = (a: number, b: number) => a - b;
export const uniqSorted = (xs: Iterable<number>) => [...new Set(xs)].sort(num);
export const emptyPick = (): Tab['pick'] => ({
  scale: 'ed',
  kind: 'edo12',
  stretch: false,
  m: 12,
  odd: 15,
  ref: null,
  msg: '',
  ok: true,
});
export const defaultCmp = (): Tab['cmp'] => ({ ref: 'edo12', odd: 15, m: 12 });

/** Build a tab from generation inputs; every note starts selected. Falls back to an empty field when the inputs fail. */
export function makeTab(id: string, gen: GenSpec, name: string | null = null): Tab {
  const g = generateField(gen);
  const rep = g.ok ? g.rep : { m: { '2': 1 }, c: 1200 };
  const field = g.ok ? g.field : [];
  return {
    id,
    name,
    gen,
    field,
    rep,
    err: g.ok ? g.warn : g.err,
    sel: field.map((_, i) => i),
    mode: 0,
    lastMethod: g.ok ? gen.method : null,
    cmp: defaultCmp(),
    pick: emptyPick(),
  };
}

export function presetGen(name: string = DEFAULT_PRESET): GenSpec {
  const p = presetByName(name);
  return p ? genFromPreset(p) : defaultGen();
}

export function initialState(): LabState {
  return {
    tabs: [makeTab('t1', presetGen())],
    active: 0,
    nextTab: 2,
    library: emptyLibrary(),
    notice: null,
    lastAdded: null,
    forkNote: null,
    refusal: null,
    lastLoad: null,
    hover: null,
    pin: null,
    chordHover: null,
    chordHoverPitches: null,
    chordPick: null,
    preview: null,
    sounding: new Set(),
    soundingMarks: new Set(),
    soundingGhosts: [],
    soundingPitches: [],
    soundingChords: [],
    ui: defaultUi(),
    layout: DEFAULT_LAYOUT,
    templates: DEFAULT_TEMPLATES.map((t) => ({ ...t })),
    templateNote: null,
    patterns: defaultPatterns(),
    retuner: initialRetuner(),
    shelf: emptyShelf(),
    composites: emptyComposites(),
    keys: { shift: 0, page: 0, link: null },
    relative: { monzo: zeroMonzo(), message: null },
  };
}

/** The name a tab shows. */
export const tabName = (t: Tab): string => t.name ?? autoName(t.gen);
export const activeTab = (s: LabState): Tab => s.tabs[s.active] ?? s.tabs[0];

/** Add pitch checks (M3) against the active tab's subset: its notes' places above 1/1 and the stored added pitches. */
export function checkAddedPitch(s: LabState, text: string) {
  const t = activeTab(s);
  const places = t.sel.map((i) => pitchPlace(t.field[i]?.c ?? 0, t.rep.c));
  return addedPitchError(text, places, s.ui.pairsAdded, t.rep.c);
}

/** Selected indices that exist in a field of `n` notes. */
export const fixSel = (sel: readonly number[], n: number): number[] =>
  uniqSorted(sel.filter((i) => Number.isInteger(i) && i >= 0 && i < n));
export const fixMode = (mode: number, count: number) =>
  count > 0 && Number.isInteger(mode) && mode >= 0 && mode < count ? mode : 0;

/** Indices of the field notes whose cents match (within 0.01 c) any of `cents`. */
export function matchCents(field: Note[], cents: readonly number[]): number[] {
  return field.map((_, i) => i).filter((i) => cents.some((c) => Math.abs(c - field[i].c) < 0.01));
}

/* ------------------------------------------------------------------------------------------------ regenerate */
/**
 * Rebuild a tab's field from new inputs. A failed build keeps the old field and shows the message. With `fresh` (a
 * preset, a new method) every note is selected; otherwise the selection follows its pitches (carrySelection).
 */
export function regenTab(tab: Tab, gen: GenSpec, fresh = false): Tab {
  const g = generateField(gen);
  if (!g.ok) {
    return { ...tab, gen, err: g.err };
  }
  const same = !fresh && tab.lastMethod === gen.method && tab.field.length > 0;
  if (tab.pending && g.field.length > 0) {
    // the first good build of a tab restored with a broken input: bring the stored selection back
    const sel = matchCents(g.field, tab.pending.cents);
    const { pending, ...rest } = tab;
    return {
      ...rest,
      gen,
      field: g.field,
      rep: g.rep,
      err: g.warn,
      sel,
      mode: fixMode(pending.mode, sel.length),
      lastMethod: gen.method,
    };
  }
  const sel = uniqSorted(carrySelection(tab.field, tab.sel, g.field, same, gen.keepNew));
  return {
    ...tab,
    gen,
    field: g.field,
    rep: g.rep,
    err: g.warn,
    sel,
    mode: fixMode(tab.mode, sel.length),
    lastMethod: gen.method,
  };
}

/* -------------------------------------------------------------------------------------------- nearest scale */
/** `w:<name>` (Western library) or `m<n>` (melakarta). */
export function resolveScale(
  id: string
): { name: string; edo12: number[]; ji: string[]; swaras?: string[]; desc: string } | null {
  if (id.startsWith('w:')) {
    const sc = SCALE_LIBRARY.find((s) => s.name === id.slice(2));
    return sc ? { name: sc.name, edo12: sc.edo12, ji: sc.ji, desc: sc.desc } : null;
  }
  if (/^m\d+$/.test(id)) {
    const m = melakarta(Number(id.slice(1)));
    return m
      ? { name: `${m.n} ${m.name}`, edo12: m.edo12, ji: m.ji, swaras: m.swaras, desc: '' }
      : null;
  }
  return null;
}

const isOctave = (rep: Note) => Math.abs(rep.c - 1200) < 0.01;

/** The mode root as a field index (the first note at 0 c when nothing is selected). */
export function rootIndex(t: Tab): number {
  if (t.sel.length) {
    return t.sel[mod(t.mode, t.sel.length)];
  }
  const z = t.field.findIndex((n) => Math.abs(n.c) < EPS);
  return z >= 0 ? z : 0;
}

export function applyNearest(t: Tab): Tab {
  const { scale, kind, m } = t.pick;
  const repC = t.rep.c;
  const sc = resolveScale(scale);
  if (!t.field.length) {
    return { ...t, pick: { ...t.pick, ok: false, msg: 'There are no notes to pick from.' } };
  }
  if (scale === PICK_ODD) {
    const limit = Math.min(
      255,
      Math.max(1, Math.trunc(Number.isFinite(t.pick.odd) ? t.pick.odd : 15))
    );
    const sel = uniqSorted(oddLimitSubset(t.field, limit));
    if (sel.length === 0) {
      return {
        ...t,
        pick: {
          ...t.pick,
          odd: limit,
          ok: false,
          msg: `No notes within odd limit ${limit} (notes without a ratio, such as EDO steps, have none). The subset was not changed.`,
        },
      };
    }
    return {
      ...t,
      sel,
      mode: 0,
      pick: {
        ...t.pick,
        odd: limit,
        ok: true,
        msg: `Picked ${sel.length} notes with odd limit ${limit} or less.`,
      },
    };
  }
  if (!sc) {
    const n = Math.min(1000, Math.max(1, Math.trunc(Number.isFinite(m) ? m : 12)));
    const sel = uniqSorted(nearestEdSubset(t.field, repC, n));
    return {
      ...t,
      sel,
      mode: 0,
      cmp: { ...t.cmp, ref: 'medo', m: n },
      pick: {
        ...t.pick,
        ok: true,
        msg: `Picked ${sel.length} notes nearest ${n} equal divisions.`,
      },
    };
  }
  const stretch = t.pick.stretch && !isOctave(t.rep);
  const root = rootIndex(t);
  const r = nearestScaleSubset(
    t.field,
    scaleTargets(sc, kind, stretch ? repC : undefined),
    repC,
    root
  );
  if (!r.ok) {
    return { ...t, pick: { ...t.pick, ok: false, msg: `${r.reason} The subset was not changed.` } };
  }
  const sel = uniqSorted(r.idx);
  let msg = `Picked ${r.idx.length} notes: max ±${r.maxErr.toFixed(2)} c, mean ${r.meanAbsErr.toFixed(2)} c (the root is the mode root).`;
  if (!isOctave(t.rep) && !stretch) {
    msg += ` The repeat is ${repC.toFixed(2)} c, not an octave: the scale's cents above the root were used unchanged (any that exceed the repeat wrap around it). Tick Octave → repeat to stretch it.`;
  }
  if (stretch) {
    msg += ` Stretched: the scale's octave now spans the repeat (×${(repC / 1200).toFixed(3)}).`;
  }
  return {
    ...t,
    sel,
    mode: Math.max(0, sel.indexOf(root)),
    cmp: { ...t.cmp, ref: 'picked' },
    pick: {
      ...t.pick,
      ok: true,
      msg,
      ref: {
        name: sc.name,
        kind,
        stretch,
        targets: scaleTargetsLabeled(sc, kind, stretch ? repC : undefined),
      },
    },
  };
}

export const withTab = (s: LabState, fn: (t: Tab) => Tab): LabState => {
  const t = activeTab(s);
  const next = fn(t);
  return next === t ? s : { ...s, tabs: s.tabs.map((x) => (x === t ? next : x)) };
};

/** Pointers into the old field mean nothing in a new one. */
export const clearPointers = (s: LabState): LabState => ({
  ...s,
  hover: null,
  pin: null,
  chordHover: null,
  chordHoverPitches: null,
  chordPick: null,
  preview: null,
  sounding: new Set(),
  soundingMarks: new Set(),
  soundingGhosts: [],
  soundingPitches: [],
  soundingChords: [],
  // the linked melody belongs to the tab it was pressed on
  keys: s.keys.link === null ? s.keys : { ...s.keys, link: null },
});

/** Apply a tab change; when the field changed, drop the pointers and lights that referred to the old one. */
export function editTab(s: LabState, fn: (t: Tab) => Tab): LabState {
  const before = activeTab(s);
  const next = withTab(s, fn);
  return activeTab(next).field === before.field ? next : clearPointers(next);
}

/** Open an owner's generator in the active tab (a preset pick): fresh build, linked, pushed to Recent. */
export function openOwner(s: LabState, key: OwnerKey): LabState {
  const g = ownerGen(s.library, key);
  if (!g) {
    return s;
  }
  const out = editTab(s, (t) => withLink(regenTab({ ...t, mode: 0 }, g, true), key));
  return { ...out, library: pushRecent(out.library, key) };
}

/**
 * Reload a shelf chord's source as a NEW tab at the end (current tabs untouched, the new one becomes active): the stored
 * generator inputs are rebuilt, the stored subset is re-resolved against that field, and the tab links to the matching preset or
 * Auto-saved generator by the owner lookup (no link when there is none; nothing is created). Chords stashed from it record
 * the chord as their parent. Refused (a reason on the shelf) at the tab cap, without a stored source, or when the inputs do not build.
 */
export function reloadChord(s: LabState, id: string): LabState {
  const chord = s.shelf.chords.find((c) => c.id === id);
  const refuse = (reason: string): LabState => ({
    ...s,
    shelf: { ...s.shelf, refusal: { reason } },
  });
  if (!chord) {
    return s;
  }
  if (!chord.source) {
    return refuse(`'${chord.name}' has no stored source to reload.`);
  }
  if (s.tabs.length >= MAX_TABS) {
    return refuse(`There are already ${MAX_TABS} tabs; close one first.`);
  }
  const src = cloneSource(chord.source);
  const base = makeTab(`t${s.nextTab}`, src.gen, src.tab ? cleanName(src.tab) || null : null);
  if (!base.field.length) {
    return refuse(`The source of '${chord.name}' does not build: ${base.err || 'no notes'}.`);
  }
  const r = resolveSubset(base.field, src.subset);
  const sel = r.sel.length ? r.sel : base.field.map((_, i) => i);
  // link only to an owner whose generator really builds this field (a stored preset label alone is not trusted)
  const want = genKey(src.gen);
  let owner: OwnerKey | null = null;
  let gen: GenSpec = { ...src.gen, preset: '' };
  for (const g of [src.gen, { ...src.gen, preset: '' }]) {
    const key = ownerOfTab(s.library, { gen: g });
    const ownerInputs = key ? ownerGen(s.library, key) : null;
    if (key && ownerInputs && genKey(ownerInputs) === want) {
      owner = key;
      gen = g; // the inputs that matched: a stale preset label is cleared
      break;
    }
  }
  const tab: Tab = {
    ...base,
    gen,
    sel,
    mode: r.sel.length ? r.mode : 0,
    fromChord: chord.id,
    ...(owner ? { link: owner } : {}),
  };
  return clearPointers({
    ...s,
    tabs: [...s.tabs, tab],
    active: s.tabs.length,
    nextTab: s.nextTab + 1,
    shelf: {
      ...s.shelf,
      refusal: null,
      lastReload: { id: chord.id, found: r.found.length, missing: r.missing.length },
    },
  });
}

/**
 * Open a composite as a NEW tab at the end (current tabs untouched, the new one becomes active): a Composite generation method
 * holding a FROZEN snapshot of the merged notes (repeat, notes, the composite's number and name). Later edits or deletion of
 * the composite change nothing here; panels work on the tab like on any field. Nothing is written to the library. Refused
 * (a reason on `composites.refusal`) at the tab cap, for an empty composite, or when the snapshot does not build.
 */
export function openComposite(
  s: LabState,
  id: number,
  merge?: { tol: number; keep: 'first' | 'recent' }
): LabState {
  const c = s.composites.list.find((x) => x.id === id);
  if (!c) {
    return s;
  }
  const refuse = (reason: string): LabState => ({
    ...s,
    composites: { ...s.composites, refusal: { reason } },
  });
  if (!c.items.length) {
    return refuse(`${c.name} is empty: add something to it first.`);
  }
  if (s.tabs.length >= MAX_TABS) {
    return refuse(`There are already ${MAX_TABS} tabs; close one first.`);
  }
  const merged = mergeComposite(c.items, activeTab(s).rep, merge);
  const snap: CompositeSnap = {
    id: c.id,
    name: c.name,
    rep: { m: merged.rep.m ? { ...merged.rep.m } : null, c: merged.rep.c },
    notes: compositeNotes(merged),
  };
  const gen: GenSpec = {
    ...defaultGen(),
    method: 'composite',
    rep: merged.rep.m ? fmtRatio(merged.rep) : `${merged.rep.c}c`,
    snap,
  };
  const tab = makeTab(`t${s.nextTab}`, gen);
  if (!tab.field.length) {
    return refuse(`${c.name} does not build a field: ${tab.err || 'no notes'}.`);
  }
  return clearPointers({
    ...s,
    tabs: [...s.tabs, tab],
    active: s.tabs.length,
    nextTab: s.nextTab + 1,
    composites: compositesReduce({ ...s.composites, refusal: null }, { type: 'composite/use', id }),
  });
}

/** The tab with its subset set to the field notes at these pitch texts (mode 0); unchanged when none is found. */
export function selectPitchTexts(tab: Tab, pitches: readonly string[]): Tab {
  const rep = tab.rep.c;
  const places = pitches.flatMap((t) => {
    const n = readNoteText(t);
    return n ? [reduceInto(n, tab.rep).c] : [];
  });
  const near = (a: number, b: number) => {
    const d = Math.abs(a - b) % rep;
    return Math.min(d, rep - d) < 1e-4;
  };
  const sel = tab.field.flatMap((n, i) => (places.some((p) => near(n.c, p)) ? [i] : []));
  return sel.length ? { ...tab, sel, mode: 0 } : tab;
}

/**
 * Switching to Cust or Rel carries the tab's current field over as that method's own text, so a scale can be edited there:
 * Rel's `notes` are the field's pitch texts (`3/2`, `700 c`); Cust's `custom` is one pitch per line with no 1/1 (the parser adds
 * it) and cents written `700c` (a bare number would read as a ratio, and `700 c` would split into two tokens). An empty field
 * (the tab has an error) carries nothing, so the method keeps its own text. Only a Cust to Rel (or Rel to Cust) switch carries:
 * leaving a generated mode never overwrites hand-made text; `gen/makeCust` is the explicit way to take a generated field.
 */
export function carriedText(t: Tab, to: Method): Partial<GenSpec> {
  if (!t.field.length || (t.gen.method !== 'custom' && t.gen.method !== 'relative')) {
    return {};
  }
  if (to === 'relative') {
    return { notes: t.field.slice(0, RELATIVE_MAX_NOTES).map(noteText) };
  }
  return to === 'custom' ? custText(t) : {};
}

export function custText(t: Tab): Partial<GenSpec> {
  const lines = t.field
    .filter((n) => n.c > 1e-6)
    .map((n) => (n.m ? noteText(n) : `${Number(n.c.toFixed(6))}c`));
  return { custom: lines.join('\n') };
}

/**
 * M8g: a subset product as a field. `new` opens a new Relative tab (1/1 and the products) from any method, as the active tab;
 * `replace` makes the active tab's field 1/1 and the products (a Relative tab keeps its method, any other becomes Relative; the
 * saved generator it was linked to is untouched, the tab is just no longer exactly that preset). The subset becomes exactly the
 * products. Over the limit, at the tab cap or with inputs that do not build: nothing changes and `relative.message` says why.
 */
export function applyProduct(
  s: LabState,
  pitches: readonly string[],
  how: 'new' | 'replace'
): LabState {
  const t = activeTab(s);
  const refuse = (message: string): LabState => ({ ...s, relative: { ...s.relative, message } });
  const notes = addProductNotes(['1/1'], pitches, t.rep);
  if (notes.length > RELATIVE_MAX_NOTES) {
    return refuse(productTooMany(notes.length));
  }
  if (how === 'replace') {
    const out = editTab(s, (x) =>
      selectPitchTexts(
        regenTab({ ...x, mode: 0 }, { ...x.gen, method: 'relative', preset: '', notes }, true),
        pitches
      )
    );
    const now = activeTab(out);
    if (now.err && now.field === t.field) {
      return refuse(`The product does not build a field: ${now.err}.`);
    }
    return { ...out, relative: { ...out.relative, message: null } };
  }
  if (s.tabs.length >= MAX_TABS) {
    return refuse(`There are already ${MAX_TABS} tabs; close one first.`);
  }
  const gen: GenSpec = { ...defaultGen(), method: 'relative', rep: t.gen.rep, notes };
  const made = makeTab(`t${s.nextTab}`, gen);
  if (!made.field.length) {
    return refuse(`The product does not build a field: ${made.err || 'no notes'}.`);
  }
  return clearPointers({
    ...s,
    tabs: [...s.tabs, selectPitchTexts(made, pitches)],
    active: s.tabs.length,
    nextTab: s.nextTab + 1,
    relative: { ...s.relative, message: null },
  });
}

/** A tab linked to `to` (no link when null). */
export function withLink(t: Tab, to: OwnerKey | null): Tab {
  const { link, ...rest } = t;
  return link === undefined && to === null ? t : to === null ? rest : { ...rest, link: to };
}

/** Link the active tab to an owner (null: unlink). */
export function setLink(s: LabState, key: OwnerKey | null): LabState {
  const t = activeTab(s);
  if ((t.link ?? null) === key) {
    return s;
  }
  return { ...s, tabs: s.tabs.map((x) => (x === t ? withLink(x, key) : x)) };
}
