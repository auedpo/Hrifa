import {
  createDiscreteRollRows,
  type RollRowDescriptor,
  type RollRowMarker,
  type RollRows,
} from '../../components/PianoRoll';
import {
  EPS,
  buildField,
  cleanOddLimit,
  genAdditive,
  genCps,
  genEdo,
  genHarmonic,
  genOrthoplex,
  genusNotes,
  mFrac,
  mulNotes,
  parseCustom,
  parseInterval,
  relativeNotes,
  sanitizeRelativeNotes,
  type AdditiveAxis,
  type Note,
} from '../../lib/harmonic-field';
import { monzoAddOctaves, monzoToOctaves } from '../../lib/pitch-output/monzo';
import {
  formatNotationPitch,
  type NotationId,
  type NotationRoot,
} from '../../lib/pitch-output/notation';
import {
  MIDICENTS_C4,
  centsPitch,
  edoPitch,
  isPlainMonzo,
  monzoPitch,
  pitchToMidicents,
  type Pitch,
} from '../../lib/pitch-output/pitch';
import type { DataPacket } from './model';
import { pitchClassName, pitchGroupToArray, type PitchItemValue } from './pitch';
import { pitchLabel } from './routeTreatments';

/**
 * Shared read-only localStorage key written by Harmonic Field Lab's workspace tabs.
 * Never written from the composition workbench (logged as a deliberate exception in `DECISIONS.md`).
 */
export const LAB_TABS_STORAGE_KEY = 'hrifa.harmonic-field-lab.tabs.v1';

export const TUNING_ROW_SOURCES = ['12-edo', 'project-edo', 'lab-field', 'desk-pitch-set'] as const;
export type TuningRowSource = (typeof TUNING_ROW_SOURCES)[number];

/** Gutter width for School A tuning-aware rows (`W-91` / `MOCK.tuning-roll.html`). */
export const TUNING_GUTTER_WIDTH = 112;

const MAX_TUNING_ROWS = 512;
const PRIME_SLOTS = 25;

export interface TuningPitchLabelOptions {
  unfoldedRatio?: boolean;
  notation?: NotationId;
  notationRoot?: NotationRoot;
}

export interface LabActiveFieldSnapshot {
  tabName: string;
  method: string;
  rep: Note;
  field: Note[];
  subsetCents: number[];
  edoN?: number;
}

export interface TuningRollResult {
  rows: RollRows | undefined;
  summary: string;
  notice: string | null;
  activeSource: TuningRowSource;
  subsetCount: number;
  fieldCount: number;
  effectiveFolded: boolean;
}

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Formats an exact canonical `Pitch` for School A gutter labels and note bodies.
 * Defaults to `ratio (+/- octave)` (e.g. `3/2 +1`); when `unfoldedRatio` is true, renders the
 * unfolded reduced fraction (`3/1`, `5/8`) if both terms are within JS safe integer range and concise.
 */
export function formatTuningPitchLabel(pitch: Pitch, options?: TuningPitchLabelOptions): string {
  if (options?.notation && options.notation !== 'default') {
    const formatted = formatNotationPitch(pitch, options.notation, options.notationRoot);
    if (formatted !== null) {
      return formatted;
    }
  }
  switch (pitch.kind) {
    case 'monzo': {
      if (options?.unfoldedRatio) {
        const [num, den] = mFrac(pitch.monzo);
        if (num <= MAX_SAFE_BIGINT && den <= MAX_SAFE_BIGINT) {
          const text = `${num}/${den}`;
          if (text.length <= 16) {
            return text;
          }
        }
      }
      const octaves = Math.floor(monzoToOctaves(pitch.monzo) + 1e-9);
      const reduced = monzoAddOctaves(pitch.monzo, -octaves);
      const [num, den] = mFrac(reduced);
      const ratio = `${num}/${den}`;
      if (octaves === 0) {
        return ratio;
      }
      return octaves > 0 ? `${ratio} +${octaves}` : `${ratio} ${octaves}`;
    }
    case 'edo': {
      const oct = Math.floor(pitch.step / pitch.edo);
      const pc = ((pitch.step % pitch.edo) + pitch.edo) % pitch.edo;
      const name = pitchClassName(pc, pitch.edo);
      if (!/^\d+$/.test(name)) {
        return `${name}${4 + oct}`;
      }
      return `${pc}/${pitch.edo} (${4 + oct})`;
    }
    case 'cents':
      return pitchLabel(pitchToMidicents(pitch), options?.notation, options?.notationRoot);
  }
}

/** Prime-limit marker role for the School A custom key-strip. */
export function tuningRowMarkerFor(pitch: Pitch): RollRowMarker {
  if (pitch.kind === 'edo') {
    return 'edo';
  }
  if (pitch.kind === 'cents') {
    return 'none';
  }
  let maxOdd = 0;
  for (const [prime, exp] of Object.entries(pitch.monzo)) {
    if (exp === 0 || prime === '2') {
      continue;
    }
    maxOdd = Math.max(maxOdd, Number(prime));
  }
  if (maxOdd === 0) {
    return 'root';
  }
  if (maxOdd <= 3) {
    return 'prime-3';
  }
  if (maxOdd <= 5) {
    return 'prime-5';
  }
  if (maxOdd <= 7) {
    return 'prime-7';
  }
  return 'prime-high';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function posInt(value: unknown, fallback: number, min = 1, max = 2048): number {
  const n = typeof value === 'number' ? value : parseInt(String(value), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback;
}

function parseSnapshotNote(raw: unknown): Note | null {
  if (!isRecord(raw) || typeof raw.c !== 'number' || !Number.isFinite(raw.c)) {
    return null;
  }
  if (raw.m === null || raw.m === undefined) {
    return { m: null, c: raw.c };
  }
  if (!isPlainMonzo(raw.m)) {
    return null;
  }
  const monzo: Record<string, number> = {};
  for (const [prime, exp] of Object.entries(raw.m)) {
    if (exp !== 0) {
      monzo[prime] = exp;
    }
  }
  return { m: monzo, c: raw.c };
}

function describeSnapshotTab(snap: Record<string, unknown>, method: string): string {
  if (typeof snap.preset === 'string' && snap.preset.trim()) {
    return snap.preset.trim().slice(0, 60);
  }
  switch (method) {
    case 'harmonic':
      return `Harmonics from ${posInt(snap.h, 8, 1, 100000)}`;
    case 'subharmonic':
      return `Subharmonics from ${posInt(snap.h, 8, 1, 100000)}`;
    case 'edo':
      return `${posInt(snap.edoN, 12, 1, 2048)}-EDO`;
    case 'additive':
      return 'Lattice';
    case 'cps':
      return 'CPS';
    case 'relative':
      return 'Relative pitches';
    case 'composite':
      return isRecord(snap.snap) && typeof snap.snap.name === 'string' && snap.snap.name.trim()
        ? snap.snap.name.trim().slice(0, 60)
        : 'Composite';
    default:
      return 'Lab Field';
  }
}

/**
 * Pure read-only decoder for `hrifa.harmonic-field-lab.tabs.v1`. Never writes to storage and never
 * throws on malformed or partial JSON.
 */
export function parseLabActiveField(raw: string | null): LabActiveFieldSnapshot | null {
  if (!raw) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.list) || parsed.list.length === 0) {
    return null;
  }
  const activeIdx =
    typeof parsed.active === 'number' && Number.isFinite(parsed.active)
      ? Math.min(parsed.list.length - 1, Math.max(0, Math.trunc(parsed.active)))
      : 0;
  const entry = parsed.list[activeIdx];
  if (!isRecord(entry) || !isRecord(entry.snap)) {
    return null;
  }
  const snap = entry.snap;
  const method = typeof snap.gen === 'string' ? snap.gen : 'harmonic';
  const mask =
    Array.isArray(snap.mask) && snap.mask.length === PRIME_SLOTS
      ? snap.mask.map((flag) => flag !== false)
      : Array<boolean>(PRIME_SLOTS).fill(true);
  const oddLimit = cleanOddLimit(snap.oddLimit);
  const subsetCents = Array.isArray(snap.selCents)
    ? snap.selCents.filter((c): c is number => typeof c === 'number' && Number.isFinite(c))
    : [];
  const rawName = typeof entry.name === 'string' ? entry.name.trim().slice(0, 60) : '';
  const tabName = rawName || describeSnapshotTab(snap, method);

  if (method === 'composite') {
    if (!isRecord(snap.snap) || !Array.isArray(snap.snap.notes)) {
      return null;
    }
    const rep = parseSnapshotNote(snap.snap.rep);
    const notes = snap.snap.notes.map(parseSnapshotNote).filter((n): n is Note => n !== null);
    if (!rep || !(rep.c > EPS) || notes.length === 0) {
      return null;
    }
    const built = buildField(notes, rep, mask, oddLimit);
    return { tabName, method, rep, field: built.notes, subsetCents };
  }

  const rep = parseInterval(typeof snap.rep === 'string' && snap.rep.trim() ? snap.rep : '2/1');
  if (!rep || !(rep.c > EPS)) {
    return null;
  }

  try {
    let notes: Note[];
    let edoN: number | undefined;
    switch (method) {
      case 'harmonic':
        notes = genHarmonic(posInt(snap.h, 8, 1, 100000), rep, false);
        break;
      case 'subharmonic':
        notes = genHarmonic(posInt(snap.h, 8, 1, 100000), rep, true);
        break;
      case 'edo':
        edoN = posInt(snap.edoN, 12, 1, 2048);
        notes = genEdo(edoN, rep);
        break;
      case 'additive': {
        if (snap.shape === 'genus') {
          notes = genusNotes(typeof snap.genusN === 'string' ? snap.genusN : '', rep);
          break;
        }
        const rawAxes = Array.isArray(snap.axes) ? snap.axes : [];
        const axes: AdditiveAxis[] = [];
        for (let i = 0; i < 3; i += 1) {
          const ax = rawAxes[i];
          if (!isRecord(ax) || (i > 0 && ax.on === false)) {
            continue;
          }
          const gen = parseInterval(typeof ax.g === 'string' ? ax.g : '3/2');
          if (!gen || Math.abs(gen.c) < EPS) {
            return null;
          }
          axes.push({ g: gen, n: posInt(ax.n, 1), ctr: posInt(ax.ctr, 0, 0) });
        }
        if (axes.length === 0) {
          return null;
        }
        notes =
          snap.shape === 'diamond'
            ? genOrthoplex(
                axes.map((a) => ({ g: a.g })),
                posInt(snap.dist, 3, 0, 64),
                snap.bidir !== false
              )
            : genAdditive(axes);
        break;
      }
      case 'cps': {
        const text = typeof snap.cpsF === 'string' ? snap.cpsF : '';
        const factors: Note[] = [];
        for (const tok of text.split(/[\s,]+/).filter(Boolean)) {
          const n = parseInterval(tok);
          if (!n) {
            return null;
          }
          factors.push(n);
        }
        notes = genCps(factors, posInt(snap.cpsK, 2, 1, 64));
        break;
      }
      case 'relative':
        notes = relativeNotes(sanitizeRelativeNotes(snap.notes));
        break;
      default:
        notes = parseCustom(typeof snap.custom === 'string' ? snap.custom : '', rep);
        break;
    }
    const built = buildField(notes, rep, mask, oddLimit);
    return {
      tabName,
      method,
      rep,
      field: built.notes,
      subsetCents,
      ...(edoN !== undefined ? { edoN } : {}),
    };
  } catch {
    return null;
  }
}

/** Reads Harmonic Field Lab's active tab read-only from browser storage. Never writes to storage. */
export function readLabActiveField(
  storage?: Pick<Storage, 'getItem'> | null
): LabActiveFieldSnapshot | null {
  const source = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!source) {
    return null;
  }
  try {
    return parseLabActiveField(source.getItem(LAB_TABS_STORAGE_KEY));
  } catch {
    return null;
  }
}

function octaveSpanForCount(perOctave: number): number {
  const maxHalf = Math.max(1, Math.floor((MAX_TUNING_ROWS / Math.max(1, perOctave) - 1) / 2));
  return Math.min(perOctave <= 16 ? 4 : 3, maxHalf);
}

function modCents1200(cents: number): number {
  return ((cents % 1200) + 1200) % 1200;
}

function sortAndFinalizeDescriptors(
  items: ReadonlyArray<Omit<RollRowDescriptor, 'index'>>
): RollRowDescriptor[] {
  const sorted = [...items].sort((a, b) => b.pitchMidicents - a.pitchMidicents);
  const deduped: Omit<RollRowDescriptor, 'index'>[] = [];
  for (const item of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(prev.pitchMidicents - item.pitchMidicents) <= 1e-4) {
      if (item.tone === 'root' || (item.tone === 'subset' && prev.tone === 'field')) {
        deduped[deduped.length - 1] = item;
      }
      continue;
    }
    deduped.push(item);
  }
  return deduped.map((row, index) => ({ ...row, index }));
}

function buildProjectEdoResult(options: {
  edo: number;
  pitchSetPcs: readonly number[];
  folded: boolean;
  notation?: NotationId;
  notationRoot?: NotationRoot;
  notice?: string | null;
}): TuningRollResult {
  const edo = Math.max(1, Math.round(options.edo));
  const subsetSet = new Set(options.pitchSetPcs.map((pc) => ((pc % edo) + edo) % edo));
  const effectiveFolded = options.folded && subsetSet.size > 0;
  const notice =
    options.notice ??
    (options.folded && subsetSet.size === 0 ? 'No pitch set selected — showing full EDO.' : null);
  const perOctave = effectiveFolded ? subsetSet.size : edo;
  const octHalf = octaveSpanForCount(perOctave);
  const rows: Omit<RollRowDescriptor, 'index'>[] = [];
  for (let oct = octHalf; oct >= -octHalf; oct -= 1) {
    for (let pc = edo - 1; pc >= 0; pc -= 1) {
      const inSubset = subsetSet.has(pc);
      if (effectiveFolded && !inSubset) {
        continue;
      }
      const step = oct * edo + pc;
      const pitch = edoPitch(edo, step);
      const isRoot = pc === 0;
      rows.push({
        id: `edo:${edo}:${step}`,
        label: formatTuningPitchLabel(pitch, {
          notation: options.notation,
          notationRoot: options.notationRoot,
        }),
        sublabel: edo === 12 ? undefined : `step ${step}`,
        tone: isRoot ? 'root' : inSubset ? 'subset' : 'field',
        emphasized: isRoot,
        marker: isRoot ? 'root' : 'edo',
        pitchMidicents: pitchToMidicents(pitch),
        pitch,
      });
    }
  }
  const finalized = sortAndFinalizeDescriptors(rows);
  return {
    rows: createDiscreteRollRows({
      kind: 'tuning',
      rows: finalized,
      gutterWidth: TUNING_GUTTER_WIDTH,
    }),
    summary: `${edo}-EDO`,
    notice,
    activeSource: 'project-edo',
    subsetCount: subsetSet.size,
    fieldCount: edo,
    effectiveFolded,
  };
}

function labNoteToPitch(note: Note, snapshot: LabActiveFieldSnapshot): Pitch {
  if (snapshot.method === 'edo' && snapshot.edoN && Math.abs(snapshot.rep.c - 1200) < 1e-4) {
    return edoPitch(snapshot.edoN, Math.round((note.c * snapshot.edoN) / 1200));
  }
  if (note.m) {
    return monzoPitch(note.m);
  }
  return centsPitch(note.c);
}

function buildLabFieldResult(options: {
  labField: LabActiveFieldSnapshot | null;
  folded: boolean;
  unfoldedRatioLabels?: boolean;
  notation?: NotationId;
  notationRoot?: NotationRoot;
}): TuningRollResult {
  const { labField, folded, unfoldedRatioLabels, notation, notationRoot } = options;
  if (!labField || labField.field.length === 0) {
    return {
      rows: undefined,
      summary: '12-EDO',
      notice: 'No active Harmonic Field Lab tab found — showing 12-EDO.',
      activeSource: '12-edo',
      subsetCount: 0,
      fieldCount: 128,
      effectiveFolded: false,
    };
  }
  const subsetIndices = new Set<number>();
  labField.field.forEach((note, index) => {
    if (labField.subsetCents.some((target) => Math.abs(target - note.c) <= 0.5)) {
      subsetIndices.add(index);
    }
  });
  const effectiveFolded = folded && subsetIndices.size > 0;
  const notice =
    folded && subsetIndices.size === 0 ? 'No subset selected in Lab — showing full field.' : null;
  const activeCount = effectiveFolded ? subsetIndices.size : labField.field.length;
  const maxHalfRepeats = Math.max(
    1,
    Math.floor((MAX_TUNING_ROWS / Math.max(1, activeCount) - 1) / 2)
  );
  const centsReach = activeCount <= 16 ? 4800 : 3600;
  const desiredRepeats = Math.max(1, Math.floor(centsReach / Math.max(1, labField.rep.c)));
  const kHalf = Math.min(desiredRepeats, maxHalfRepeats);
  const octaveRepeat = Math.abs(labField.rep.c - 1200) < 1e-4;
  const descriptors: Omit<RollRowDescriptor, 'index'>[] = [];
  for (let k = kHalf; k >= -kHalf; k -= 1) {
    for (let i = labField.field.length - 1; i >= 0; i -= 1) {
      const inSubset = subsetIndices.has(i);
      if (effectiveFolded && !inSubset) {
        continue;
      }
      const baseNote = labField.field[i];
      const tiledNote = k === 0 ? baseNote : mulNotes(baseNote, labField.rep, k);
      const pitch = labNoteToPitch(tiledNote, labField);
      const isRoot = Math.abs(baseNote.c) < 1e-4;
      const ratioLabel = formatTuningPitchLabel(pitch, { unfoldedRatio: unfoldedRatioLabels });
      const usesNotation = Boolean(notation && notation !== 'default');
      descriptors.push({
        id: `lab:${i}:k${k}`,
        label: usesNotation
          ? formatTuningPitchLabel(pitch, {
              unfoldedRatio: unfoldedRatioLabels,
              notation,
              notationRoot,
            })
          : ratioLabel,
        sublabel:
          usesNotation && pitch.kind === 'monzo'
            ? ratioLabel
            : isRoot && octaveRepeat
              ? `C${4 + k}`
              : `${Math.round(baseNote.c)}c`,
        tone: isRoot ? 'root' : inSubset ? 'subset' : 'field',
        emphasized: isRoot,
        marker: isRoot ? 'root' : tuningRowMarkerFor(pitch),
        pitchMidicents: pitchToMidicents(pitch),
        pitch,
      });
    }
  }
  const finalized = sortAndFinalizeDescriptors(descriptors);
  return {
    rows: createDiscreteRollRows({
      kind: 'tuning',
      rows: finalized,
      gutterWidth: TUNING_GUTTER_WIDTH,
    }),
    summary: `Lab: ${labField.tabName}`,
    notice,
    activeSource: 'lab-field',
    subsetCount: subsetIndices.size,
    fieldCount: labField.field.length,
    effectiveFolded,
  };
}

function buildDeskPitchSetResult(options: {
  block: { id: string; name: string; packet: DataPacket } | null | undefined;
  projectEdo: number;
  folded: boolean;
  notation?: NotationId;
  notationRoot?: NotationRoot;
}): TuningRollResult {
  const { block, projectEdo, folded, notation, notationRoot } = options;
  if (!block) {
    return {
      rows: undefined,
      summary: '12-EDO',
      notice: 'No Pitch set block on the desk — showing 12-EDO.',
      activeSource: '12-edo',
      subsetCount: 0,
      fieldCount: 128,
      effectiveFolded: false,
    };
  }
  const rawMidicents = block.packet.items.flatMap((item) =>
    pitchGroupToArray(item.value as PitchItemValue).filter(
      (value) => typeof value === 'number' && Number.isFinite(value)
    )
  );
  if (rawMidicents.length === 0) {
    return {
      rows: undefined,
      summary: '12-EDO',
      notice: `"${block.name}" is empty — showing 12-EDO.`,
      activeSource: '12-edo',
      subsetCount: 0,
      fieldCount: 128,
      effectiveFolded: false,
    };
  }
  const uniquePcs: number[] = [];
  for (const mc of rawMidicents) {
    const pcCents = modCents1200(mc - MIDICENTS_C4);
    if (
      !uniquePcs.some((existing) => {
        const diff = Math.abs(existing - pcCents);
        return Math.min(diff, 1200 - diff) <= 0.05;
      })
    ) {
      uniquePcs.push(pcCents);
    }
  }
  uniquePcs.sort((a, b) => a - b);
  const edo = Math.max(1, Math.round(projectEdo));
  const octHalf = octaveSpanForCount(folded ? uniquePcs.length : edo + uniquePcs.length);
  const descriptors: Omit<RollRowDescriptor, 'index'>[] = [];
  const matchesBlock = (centsInOct: number) =>
    uniquePcs.some((pc) => {
      const diff = Math.abs(pc - centsInOct);
      return Math.min(diff, 1200 - diff) <= 0.05;
    });

  if (!folded) {
    for (let oct = octHalf; oct >= -octHalf; oct -= 1) {
      for (let stepInOct = edo - 1; stepInOct >= 0; stepInOct -= 1) {
        const centsInOct = (stepInOct * 1200) / edo;
        const step = oct * edo + stepInOct;
        const pitch = edoPitch(edo, step);
        const isRoot = stepInOct === 0;
        const inSubset = matchesBlock(centsInOct);
        descriptors.push({
          id: `desk-edo:${edo}:${step}`,
          label: formatTuningPitchLabel(pitch, { notation, notationRoot }),
          sublabel: edo === 12 ? undefined : `step ${step}`,
          tone: isRoot ? 'root' : inSubset ? 'subset' : 'field',
          emphasized: isRoot,
          marker: isRoot ? 'root' : 'edo',
          pitchMidicents: pitchToMidicents(pitch),
          pitch,
        });
      }
    }
  }

  for (let oct = octHalf; oct >= -octHalf; oct -= 1) {
    uniquePcs.forEach((pcCents, pcIdx) => {
      const nearestEdoStep = Math.round((pcCents * edo) / 1200);
      const nearEdo = Math.abs((nearestEdoStep * 1200) / edo - pcCents) <= 0.05;
      const pitch = nearEdo
        ? edoPitch(edo, oct * edo + nearestEdoStep)
        : centsPitch(oct * 1200 + pcCents);
      const isRoot = Math.abs(pcCents) <= 0.05 || Math.abs(pcCents - 1200) <= 0.05;
      descriptors.push({
        id: `desk:${block.id}:${pcIdx}:o${oct}`,
        label: nearEdo
          ? formatTuningPitchLabel(pitch, { notation, notationRoot })
          : notation && notation !== 'default'
            ? formatTuningPitchLabel(pitch, { notation, notationRoot })
            : `${Math.round(pcCents)}c`,
        sublabel: isRoot ? `C${4 + oct}` : `${Math.round(pcCents)}c`,
        tone: isRoot ? 'root' : 'subset',
        emphasized: isRoot,
        marker: isRoot ? 'root' : nearEdo ? 'edo' : 'none',
        pitchMidicents: pitchToMidicents(pitch),
        pitch,
      });
    });
  }

  const finalized = sortAndFinalizeDescriptors(descriptors);
  return {
    rows: createDiscreteRollRows({
      kind: 'tuning',
      rows: finalized,
      gutterWidth: TUNING_GUTTER_WIDTH,
    }),
    summary: block.name,
    notice: null,
    activeSource: 'desk-pitch-set',
    subsetCount: uniquePcs.length,
    fieldCount: edo,
    effectiveFolded: folded,
  };
}

/**
 * Builds School A tuning-aware `RollRows` from the chosen source and Folded/Full state.
 * Falls back cleanly (Full Field or default 12-EDO `undefined`) with a quiet status `notice`
 * instead of returning an empty row list.
 */
export function buildTuningRollRows(options: {
  source: TuningRowSource;
  folded: boolean;
  unfoldedRatioLabels?: boolean;
  notation?: NotationId;
  notationRoot?: NotationRoot;
  projectEdo: number;
  projectPitchSetPcs: readonly number[];
  labField: LabActiveFieldSnapshot | null;
  deskPitchSetBlock?: { id: string; name: string; packet: DataPacket } | null;
}): TuningRollResult {
  switch (options.source) {
    case '12-edo':
      return {
        rows: undefined,
        summary: '12-EDO',
        notice: null,
        activeSource: '12-edo',
        subsetCount: 0,
        fieldCount: 128,
        effectiveFolded: false,
      };
    case 'project-edo':
      return buildProjectEdoResult({
        edo: options.projectEdo,
        pitchSetPcs: options.projectPitchSetPcs,
        folded: options.folded,
        notation: options.notation,
        notationRoot: options.notationRoot,
      });
    case 'lab-field':
      return buildLabFieldResult({
        labField: options.labField,
        folded: options.folded,
        unfoldedRatioLabels: options.unfoldedRatioLabels,
        notation: options.notation,
        notationRoot: options.notationRoot,
      });
    case 'desk-pitch-set':
      return buildDeskPitchSetResult({
        block: options.deskPitchSetBlock,
        projectEdo: options.projectEdo,
        folded: options.folded,
        notation: options.notation,
        notationRoot: options.notationRoot,
      });
  }
}
