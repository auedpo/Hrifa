import {
  MIN_LINE_GAP,
  barLabelStep,
  createDiscreteRollRows,
  type PianoRollDrawnGridLine,
  type PianoRollGridSource,
  type RollRowDescriptor,
  type RollRowMarker,
  type RollRows,
} from '../../components/PianoRoll';
import { type NotationId, type NotationRoot } from '../../lib/pitch-output/notation';
import { pitchFromMidicents, pitchToMidicents, type Pitch } from '../../lib/pitch-output/pitch';
import type { DataPacket, Provenance } from './model';
import { isNoteItem, pitchKey, type NoteItem } from './notesEdits';
import { pitchLabel } from './routeTreatments';
import { parseMeter } from './transport';
import { formatTuningPitchLabel } from './tuningRows';

export const RHYTHM_GUTTER_WIDTH = 112;
export const RHYTHM_VOICE_TRANSFORMATION = 'rhythm-voice';
export const DEFAULT_RHYTHM_VOICE_COUNT = 1;
export const MAX_RHYTHM_VOICE_COUNT = 16;

/**
 * Distinct GM-style default pitches per unpitched voice slot so Rhythm hits remain separated when
 * switching to Pitch mode instead of stacking on a single pitch.
 */
export const DEFAULT_VOICE_MIDICENTS = [
  3600, 3800, 4200, 4600, 4800, 5000, 5200, 5500, 5700, 5900, 6000, 6200, 6400, 6500, 6700, 6900,
] as const;

export type RhythmGridScope = 'bar' | 'beat';

export interface RatioGridSpec {
  numerator: number;
  denominator: number;
  label: string;
}

export const RATIO_GRID_PRESETS: readonly RatioGridSpec[] = [
  { numerator: 3, denominator: 4, label: '3:4' },
  { numerator: 5, denominator: 4, label: '5:4' },
  { numerator: 7, denominator: 4, label: '7:4' },
  { numerator: 5, denominator: 3, label: '5:3' },
];

export interface RhythmVoiceInfo {
  id: string;
  label: string;
  order: number;
  marker: RollRowMarker;
  defaultMidicents: number;
  defaultPitch: Pitch;
}

export interface RhythmRollModel {
  rows: RollRows;
  voices: RhythmVoiceInfo[];
  rowIdByItemId: ReadonlyMap<string, string>;
  voiceByRowId: ReadonlyMap<string, RhythmVoiceInfo>;
}

const EPSILON = 1e-9;

function voiceMarkerForIndex(index: number): RollRowMarker {
  const markers: readonly RollRowMarker[] = ['root', 'prime-3', 'prime-5', 'prime-7', 'prime-high'];
  return markers[Math.abs(index) % markers.length];
}

/** Parses `"P:Q"` where P and Q are whole numbers in `1..32`, or null when invalid. */
export function parseRatioGrid(text: string | null | undefined): RatioGridSpec | null {
  if (typeof text !== 'string') {
    return null;
  }
  const match = /^\s*(\d{1,2})\s*:\s*(\d{1,2})\s*$/.exec(text);
  if (!match) {
    return null;
  }
  const numerator = Number(match[1]);
  const denominator = Number(match[2]);
  if (
    !Number.isInteger(numerator) ||
    !Number.isInteger(denominator) ||
    numerator < 1 ||
    numerator > 32 ||
    denominator < 1 ||
    denominator > 32
  ) {
    return null;
  }
  return { numerator, denominator, label: `${numerator}:${denominator}` };
}

/**
 * Polyrhythmic / ratio `PianoRollGridSource` for M4. Renders bar lines plus primary cross-ratio
 * subdivisions (`P` divisions per bar or beat) and secondary base divisions (`Q`), thinned safely by
 * zoom so distant views never flood the canvas.
 */
export function ratioGridSourceFor(
  meter: string,
  ratio: RatioGridSpec,
  scope: RhythmGridScope
): {
  gridLines: PianoRollGridSource;
  gridUnit: number;
  snapQuarters: (quarters: number, mode?: 'nearest' | 'floor') => number;
  snapSteps: readonly number[];
} {
  const { numerator, denominator } = parseMeter(meter);
  const beat = 4 / Math.max(1, denominator);
  const bar = Math.max(1, numerator) * beat;
  const span = scope === 'bar' ? bar : beat;
  const gridUnit = span / ratio.numerator;
  const rawGuides: number[] = [0, 1];
  for (let i = 1; i < ratio.numerator; i += 1) {
    rawGuides.push(i / ratio.numerator);
  }
  for (let j = 1; j < ratio.denominator; j += 1) {
    rawGuides.push(j / ratio.denominator);
  }
  rawGuides.sort((a, b) => a - b);
  const guides: number[] = [];
  for (const g of rawGuides) {
    if (guides.length === 0 || g - guides[guides.length - 1] > EPSILON) {
      guides.push(g);
    }
  }

  const snapQuarters = (quarters: number, mode: 'nearest' | 'floor' = 'nearest'): number => {
    if (!Number.isFinite(quarters) || quarters <= 0) {
      return 0;
    }
    const spanIndex = Math.floor(quarters / span + EPSILON);
    const rem = Math.max(0, quarters - spanIndex * span);
    if (mode === 'floor') {
      let picked = 0;
      for (const g of guides) {
        const candidate = g * span;
        if (candidate <= rem + EPSILON) {
          picked = candidate;
        }
      }
      return spanIndex * span + picked;
    }
    let picked = 0;
    let bestDist = Infinity;
    for (const g of guides) {
      const candidate = g * span;
      const dist = Math.abs(candidate - rem);
      if (dist < bestDist) {
        bestDist = dist;
        picked = candidate;
      }
    }
    return spanIndex * span + picked;
  };

  const gridLines: PianoRollGridSource = (from, to, pixelsPerQuarter, extent) => {
    const startWindow = Math.max(0, from);
    const endWindow = Math.min(Math.max(0, extent), to);
    const lines = new Map<number, PianoRollDrawnGridLine>();
    const put = (at: number, entry: PianoRollDrawnGridLine) => {
      if (at < startWindow - EPSILON || at > endWindow + EPSILON) {
        return;
      }
      const key = Math.round(at * 1_000_000);
      const prev = lines.get(key);
      if (
        !prev ||
        (entry.kind === 'bar' && prev.kind !== 'bar') ||
        (!entry.subdivision && prev.subdivision)
      ) {
        lines.set(key, entry);
      }
    };

    let barStride = 1;
    while (barStride * bar * pixelsPerQuarter < MIN_LINE_GAP && barStride < 2 ** 30) {
      barStride *= 2;
    }
    const labelStep = Math.max(
      barStride,
      barLabelStep({ numerator, denominator }, pixelsPerQuarter, extent)
    );
    const firstBar = Math.max(0, Math.floor(startWindow / bar - EPSILON));
    const lastBar = Math.ceil(endWindow / bar + EPSILON);
    for (let barIndex = firstBar; barIndex <= lastBar; barIndex += 1) {
      if (barIndex % barStride !== 0) {
        continue;
      }
      const at = barIndex * bar;
      put(at, {
        at,
        kind: 'bar',
        subdivision: false,
        label: barIndex % labelStep === 0 ? String(barIndex + 1) : undefined,
      });
    }

    const primaryGapPx = (span / ratio.numerator) * pixelsPerQuarter;
    const secondaryGapPx = (span / ratio.denominator) * pixelsPerQuarter;
    const firstSpan = Math.max(0, Math.floor(startWindow / span - EPSILON));
    const lastSpan = Math.ceil(endWindow / span + EPSILON);

    for (let spanIndex = firstSpan; spanIndex <= lastSpan; spanIndex += 1) {
      const base = spanIndex * span;
      if (base > extent + EPSILON) {
        break;
      }
      if (scope === 'beat' && spanIndex > 0) {
        put(base, { at: base, kind: 'beat', subdivision: false });
      }
      if (secondaryGapPx >= MIN_LINE_GAP) {
        for (let j = 1; j < ratio.denominator; j += 1) {
          put(base + (j * span) / ratio.denominator, {
            at: base + (j * span) / ratio.denominator,
            kind: 'beat',
            subdivision: true,
          });
        }
      }
      if (primaryGapPx >= MIN_LINE_GAP) {
        for (let i = 1; i < ratio.numerator; i += 1) {
          put(base + (i * span) / ratio.numerator, {
            at: base + (i * span) / ratio.numerator,
            kind: 'beat',
            subdivision: false,
            label: primaryGapPx >= 26 ? `${i}/${ratio.numerator}` : undefined,
          });
        }
      }
    }

    return [...lines.values()].sort((a, b) => a.at - b.at);
  };

  return {
    gridLines,
    gridUnit,
    snapQuarters,
    snapSteps: [span / ratio.numerator, span / ratio.denominator],
  };
}

/**
 * Extracts the voice assignment encoded in `item.provenance`. Scans newest-to-oldest so explicit
 * `rhythm-voice` edits override upstream generator origins while keeping those upstream origins
 * intact in history.
 */
export function voiceFromItemProvenance(
  item: Pick<NoteItem, 'provenance'>
): Omit<RhythmVoiceInfo, 'defaultMidicents' | 'defaultPitch'> | null {
  for (let i = item.provenance.length - 1; i >= 0; i -= 1) {
    const step = item.provenance[i];
    const params = step.parameters ?? {};
    if (step.transformation === RHYTHM_VOICE_TRANSFORMATION) {
      const voiceId = typeof params.voiceId === 'string' ? params.voiceId.trim() : '';
      if (!voiceId) {
        continue;
      }
      const label =
        typeof params.label === 'string' && params.label.trim() ? params.label : voiceId;
      return {
        id: voiceId,
        label,
        order: typeof params.order === 'number' && Number.isFinite(params.order) ? params.order : 0,
        marker: 'prime-3',
      };
    }
    if (step.transformation === 'interference-resultant') {
      const rawIndices = Array.isArray(params.generatorIndices) ? params.generatorIndices : [];
      const indices = [
        ...new Set(
          rawIndices.filter(
            (v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
          )
        ),
      ].sort((a, b) => a - b);
      if (indices.length === 1) {
        const gen = indices[0];
        return {
          id: `gen:${gen}`,
          label: `Gen ${gen + 1}`,
          order: gen,
          marker: voiceMarkerForIndex(gen),
        };
      }
      if (indices.length >= 2) {
        return {
          id: `gen:${indices.join('+')}`,
          label: `Gen ${indices.map((n) => n + 1).join(' + ')}`,
          order: 100 + indices[0] * 10 + indices.length,
          marker: 'prime-5',
        };
      }
    }
    if (step.transformation === 'interference-generator-row') {
      const idx =
        typeof params.generatorIndex === 'number' && Number.isInteger(params.generatorIndex)
          ? params.generatorIndex
          : 0;
      return {
        id: `gen:${idx}`,
        label: `Gen ${idx + 1}`,
        order: idx,
        marker: voiceMarkerForIndex(idx),
      };
    }
    if (step.transformation === 'fractioning-resultant') {
      const a = typeof params.a === 'number' ? params.a : 1;
      const b = typeof params.b === 'number' ? params.b : 1;
      return {
        id: `frac:${a}:${b}`,
        label: `Frac ${a}:${b}`,
        order: 0,
        marker: 'prime-3',
      };
    }
    if (step.transformation === 'mixer-place') {
      const channel = params.channel !== undefined ? String(params.channel) : '1';
      return {
        id: `ch:${channel}`,
        label: `Ch ${channel}`,
        order: 50,
        marker: 'prime-7',
      };
    }
  }
  return null;
}

/** Stamps or updates the `rhythm-voice` tag on an item provenance list cleanly without duplicating it. */
export function withRhythmVoiceProvenance(
  provenance: readonly Provenance[],
  voice: Pick<RhythmVoiceInfo, 'id' | 'label' | 'order'>
): Provenance[] {
  const kept = provenance.filter((step) => step.transformation !== RHYTHM_VOICE_TRANSFORMATION);
  return [
    ...kept,
    {
      sourceNodeInstance: 'note-editor',
      sourceItemIds: [],
      transformation: RHYTHM_VOICE_TRANSFORMATION,
      parameters: {
        voiceId: voice.id,
        label: voice.label,
        order: voice.order,
      },
    },
  ];
}

const RHYTHM_ORIGIN_TRANSFORMATIONS = new Set([
  'interference-resultant',
  'interference-generator-row',
  'fractioning-resultant',
]);

/**
 * Smart-defaults the editor mode (`Rhythm` vs `Pitch`) from block contents without storing mode in
 * the packet. Blocks explicitly tagged with `rhythm-voice` default to `Rhythm`; upstream
 * rhythm-generator or `mixer-place` origins default to `Rhythm` only when no melodicization step is
 * present and the block has <= 2 distinct pitches.
 */
export function defaultEditorModeForPacket(packet: DataPacket): 'pitch' | 'rhythm' {
  const items = packet.items.filter(isNoteItem);
  if (items.length === 0) {
    return 'pitch';
  }
  if (
    items.some((item) => item.provenance.some((step) => step.transformation === 'convert-to-notes'))
  ) {
    return 'pitch';
  }
  if (
    items.some((item) =>
      item.provenance.some((step) => step.transformation === RHYTHM_VOICE_TRANSFORMATION)
    )
  ) {
    return 'rhythm';
  }
  const distinctPitches = new Set(
    items.flatMap((item) => item.value.pitches.map((pitch) => pitchKey(pitch)))
  );
  const hasMelodicization = items.some((item) =>
    item.provenance.some((step) => step.transformation.toLowerCase().includes('melodiciz'))
  );
  if (!hasMelodicization && distinctPitches.size <= 2) {
    if (
      items.every((item) =>
        item.provenance.some((step) => RHYTHM_ORIGIN_TRANSFORMATIONS.has(step.transformation))
      )
    ) {
      return 'rhythm';
    }
    if (
      items.every((item) => item.provenance.some((step) => step.transformation === 'mixer-place'))
    ) {
      return 'rhythm';
    }
  }
  return 'pitch';
}

function nextFreeDefaultPitch(
  takenMidicents: ReadonlySet<number>,
  takenPitchKeys: ReadonlySet<string>,
  tuningCandidates: readonly Pitch[]
): Pitch {
  for (const candidate of tuningCandidates) {
    if (!takenPitchKeys.has(pitchKey(candidate))) {
      return candidate;
    }
  }
  for (const mc of DEFAULT_VOICE_MIDICENTS) {
    if (!takenMidicents.has(mc)) {
      return pitchFromMidicents(mc);
    }
  }
  let candidate = 3600;
  while (takenMidicents.has(candidate)) {
    candidate += 100;
  }
  return pitchFromMidicents(Math.min(12700, candidate));
}

function collectTuningCandidates(tuningRows: RollRows | undefined): Pitch[] {
  if (!tuningRows || tuningRows.kind !== 'tuning') {
    return [];
  }
  const primarySubset: Pitch[] = [];
  const primaryField: Pitch[] = [];
  const belowSubset: Pitch[] = [];
  const belowField: Pitch[] = [];
  for (let i = tuningRows.rowCount - 1; i >= 0; i -= 1) {
    const desc = tuningRows.rowAt(i);
    if (!desc.pitch) {
      continue;
    }
    const isHighlight = desc.tone === 'root' || desc.tone === 'subset';
    if (desc.pitchMidicents >= 5999) {
      (isHighlight ? primarySubset : primaryField).push(desc.pitch);
    } else {
      (isHighlight ? belowSubset : belowField).push(desc.pitch);
    }
  }
  const seen = new Set<string>();
  const out: Pitch[] = [];
  for (const group of [primarySubset, primaryField, belowSubset, belowField]) {
    for (const pitch of group) {
      const key = pitchKey(pitch);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(pitch);
      }
    }
  }
  return out;
}

/**
 * Builds Bitwig-style Rhythm Roll rows (`kind: 'rhythm'`, `gutterWidth = 112`) from a `Notes`
 * packet. Folds to populated voices/pitches only (or 1 empty slot when the block is blank), while
 * `extraVoices` (`+ Voice`) adds extra numbered slots up to `MAX_RHYTHM_VOICE_COUNT`.
 * When a non-12-EDO `tuningRows` axis is active, unassigned/new voice slots take exact canonical
 * `Pitch`es from the tuning so unfolding back to Pitch mode keeps them on-row.
 */
export function buildRhythmRollRows(
  packet: DataPacket,
  options?: {
    extraVoices?: number;
    tuningRows?: RollRows;
    unfoldedRatioLabels?: boolean;
    notation?: NotationId;
    notationRoot?: NotationRoot;
  }
): RhythmRollModel {
  const items = packet.items.filter(isNoteItem);
  const tuningCandidates = collectTuningCandidates(options?.tuningRows);
  const tuningActive = tuningCandidates.length > 0;
  const formatSub = (pitch: Pitch) =>
    tuningActive || (options?.notation && options.notation !== 'default')
      ? formatTuningPitchLabel(pitch, {
          unfoldedRatio: options?.unfoldedRatioLabels,
          notation: options?.notation,
          notationRoot: options?.notationRoot,
        })
      : pitchLabel(pitchToMidicents(pitch));

  const voiceMap = new Map<
    string,
    { info: RhythmVoiceInfo; itemPitches: Pitch[]; explicitPitch: boolean }
  >();
  const rowIdByItemId = new Map<string, string>();
  const takenPitchKeys = new Set<string>();

  let pitchGroupCount = 0;
  for (const item of items) {
    const primaryPitch = item.value.pitches[0] ?? pitchFromMidicents(6000);
    const mc = pitchToMidicents(primaryPitch);
    takenPitchKeys.add(pitchKey(primaryPitch));
    const prov = voiceFromItemProvenance(item);
    if (prov) {
      const existing = voiceMap.get(prov.id);
      if (existing) {
        existing.itemPitches.push(primaryPitch);
      } else {
        voiceMap.set(prov.id, {
          info: { ...prov, defaultMidicents: mc, defaultPitch: primaryPitch },
          itemPitches: [primaryPitch],
          explicitPitch: false,
        });
      }
      rowIdByItemId.set(item.id, prov.id);
      continue;
    }

    const key = pitchKey(primaryPitch);
    const voiceId = `pitch:${key}`;
    const existing = voiceMap.get(voiceId);
    if (existing) {
      existing.itemPitches.push(primaryPitch);
    } else {
      pitchGroupCount += 1;
      voiceMap.set(voiceId, {
        info: {
          id: voiceId,
          label: String(pitchGroupCount),
          order: 500 + pitchGroupCount,
          marker: voiceMarkerForIndex(pitchGroupCount - 1),
          defaultMidicents: Math.round(mc),
          defaultPitch: primaryPitch,
        },
        itemPitches: [primaryPitch],
        explicitPitch: true,
      });
    }
    rowIdByItemId.set(item.id, voiceId);
  }

  // Ensure provenance-grouped voices without uniform pitches hold distinct default midicents & pitches
  const takenDefaults = new Set<number>();
  const takenDefaultKeys = new Set<string>();
  const orderedPresent = [...voiceMap.values()].sort(
    (a, b) => a.info.order - b.info.order || a.info.label.localeCompare(b.info.label)
  );
  for (const entry of orderedPresent) {
    if (!entry.explicitPitch) {
      const preferredPitch = entry.itemPitches[0] ?? pitchFromMidicents(6000);
      const preferredMc = Math.round(pitchToMidicents(preferredPitch));
      if (!takenDefaults.has(preferredMc) && !takenDefaultKeys.has(pitchKey(preferredPitch))) {
        entry.info.defaultPitch = preferredPitch;
        entry.info.defaultMidicents = preferredMc;
      } else {
        const nextPitch = nextFreeDefaultPitch(takenDefaults, takenDefaultKeys, tuningCandidates);
        entry.info.defaultPitch = nextPitch;
        entry.info.defaultMidicents = pitchToMidicents(nextPitch);
      }
    }
    takenDefaults.add(Math.round(entry.info.defaultMidicents));
    takenDefaultKeys.add(pitchKey(entry.info.defaultPitch));
  }

  // Re-number un-provenanced melodic pitch voices monotonically (1, 2, 3...)
  let unnumberedIdx = 0;
  for (const entry of orderedPresent) {
    if (entry.explicitPitch) {
      unnumberedIdx += 1;
      entry.info.label = String(unnumberedIdx);
    }
  }

  const targetCount = Math.min(
    MAX_RHYTHM_VOICE_COUNT,
    Math.max(DEFAULT_RHYTHM_VOICE_COUNT, orderedPresent.length) +
      Math.max(0, Math.trunc(options?.extraVoices ?? 0))
  );

  const usedLabels = new Set(orderedPresent.map((v) => v.info.label));
  let slotNumber = 1;
  while (orderedPresent.length < targetCount) {
    let label = String(slotNumber);
    while (usedLabels.has(label)) {
      slotNumber += 1;
      label = String(slotNumber);
    }
    const id = `voice:${slotNumber}`;
    if (!voiceMap.has(id)) {
      const slotPitch = nextFreeDefaultPitch(
        takenDefaults,
        new Set([...takenPitchKeys, ...takenDefaultKeys]),
        tuningCandidates
      );
      const defaultMidicents = pitchToMidicents(slotPitch);
      takenDefaults.add(Math.round(defaultMidicents));
      takenDefaultKeys.add(pitchKey(slotPitch));
      usedLabels.add(label);
      const info: RhythmVoiceInfo = {
        id,
        label,
        order: 1000 + slotNumber,
        marker: voiceMarkerForIndex(slotNumber - 1),
        defaultMidicents,
        defaultPitch: slotPitch,
      };
      orderedPresent.push({ info, itemPitches: [], explicitPitch: false });
    }
    slotNumber += 1;
  }
  // Sort AFTER filling default empty slots so drawing on slot 2/3/4 never jumps rows to the top.
  orderedPresent.sort(
    (a, b) => a.info.order - b.info.order || a.info.label.localeCompare(b.info.label)
  );

  const voices: RhythmVoiceInfo[] = [];
  const voiceByRowId = new Map<string, RhythmVoiceInfo>();
  const descriptors: Array<Omit<RollRowDescriptor, 'index'>> = orderedPresent.map((entry) => {
    const { info, itemPitches } = entry;
    voices.push(info);
    voiceByRowId.set(info.id, info);
    let sublabel: string;
    if (itemPitches.length === 0) {
      sublabel = formatSub(info.defaultPitch);
    } else {
      let minPitch = itemPitches[0];
      let maxPitch = itemPitches[0];
      for (const p of itemPitches) {
        if (pitchToMidicents(p) < pitchToMidicents(minPitch)) {
          minPitch = p;
        }
        if (pitchToMidicents(p) > pitchToMidicents(maxPitch)) {
          maxPitch = p;
        }
      }
      sublabel =
        Math.abs(pitchToMidicents(maxPitch) - pitchToMidicents(minPitch)) <= 1
          ? formatSub(minPitch)
          : `${formatSub(minPitch)}–${formatSub(maxPitch)}`;
    }
    return {
      id: info.id,
      label: info.label,
      sublabel,
      tone: 'voice',
      marker: info.marker,
      pitchMidicents: info.defaultMidicents,
      pitch: info.defaultPitch,
    };
  });

  return {
    rows: createDiscreteRollRows({
      kind: 'rhythm',
      rows: descriptors,
      gutterWidth: RHYTHM_GUTTER_WIDTH,
    }),
    voices,
    rowIdByItemId,
    voiceByRowId,
  };
}
