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
import { pitchFromMidicents, pitchToMidicents } from '../../lib/pitch-output/pitch';
import type { DataPacket, Provenance } from './model';
import { isNoteItem, pitchKey, type NoteItem } from './notesEdits';
import { pitchLabel } from './routeTreatments';
import { parseMeter } from './transport';

export const RHYTHM_GUTTER_WIDTH = 112;
export const RHYTHM_VOICE_TRANSFORMATION = 'rhythm-voice';
export const DEFAULT_RHYTHM_VOICE_COUNT = 4;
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
): { gridLines: PianoRollGridSource; gridUnit: number } {
  const { numerator, denominator } = parseMeter(meter);
  const beat = 4 / Math.max(1, denominator);
  const bar = Math.max(1, numerator) * beat;
  const span = scope === 'bar' ? bar : beat;
  const gridUnit = span / ratio.numerator;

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

  return { gridLines, gridUnit };
}

/**
 * Extracts the voice assignment encoded in `item.provenance`. Scans newest-to-oldest so explicit
 * `rhythm-voice` edits override upstream generator origins while keeping those upstream origins
 * intact in history.
 */
export function voiceFromItemProvenance(
  item: Pick<NoteItem, 'provenance'>
): Omit<RhythmVoiceInfo, 'defaultMidicents'> | null {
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
 * the packet. Blocks tagged with `rhythm-voice` or rhythm-generator origins default to `Rhythm`;
 * `mixer-place` blocks default to `Rhythm` only when limited to <= 2 distinct pitches.
 */
export function defaultEditorModeForPacket(packet: DataPacket): 'pitch' | 'rhythm' {
  const items = packet.items.filter(isNoteItem);
  if (items.length === 0) {
    return 'pitch';
  }
  if (
    items.some((item) =>
      item.provenance.some((step) => step.transformation === RHYTHM_VOICE_TRANSFORMATION)
    )
  ) {
    return 'rhythm';
  }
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
    const distinct = new Set(
      items.flatMap((item) => item.value.pitches.map((pitch) => pitchKey(pitch)))
    );
    if (distinct.size <= 2) {
      return 'rhythm';
    }
  }
  return 'pitch';
}

function nextFreeDefaultMidicents(used: ReadonlySet<number>): number {
  for (const mc of DEFAULT_VOICE_MIDICENTS) {
    if (!used.has(mc)) {
      return mc;
    }
  }
  let candidate = 3600;
  while (used.has(candidate)) {
    candidate += 100;
  }
  return Math.min(12700, candidate);
}

/**
 * Builds Bitwig-style Rhythm Roll rows (`kind: 'rhythm'`, `gutterWidth = 112`) from a `Notes`
 * packet. Never folds away empty voice slots: present voices are always shown alongside default
 * numbered slots (`1`, `2`, `3`, `4`, ... up to `MAX_RHYTHM_VOICE_COUNT`).
 */
export function buildRhythmRollRows(
  packet: DataPacket,
  options?: { extraVoices?: number }
): RhythmRollModel {
  const items = packet.items.filter(isNoteItem);
  const voiceMap = new Map<
    string,
    { info: RhythmVoiceInfo; itemMidicents: number[]; explicitPitch: boolean }
  >();
  const rowIdByItemId = new Map<string, string>();
  const usedMidicents = new Set<number>();

  let pitchGroupCount = 0;
  for (const item of items) {
    const mc = item.value.pitches[0] ? pitchToMidicents(item.value.pitches[0]) : 6000;
    const prov = voiceFromItemProvenance(item);
    if (prov) {
      const existing = voiceMap.get(prov.id);
      if (existing) {
        existing.itemMidicents.push(mc);
      } else {
        voiceMap.set(prov.id, {
          info: { ...prov, defaultMidicents: mc },
          itemMidicents: [mc],
          explicitPitch: false,
        });
      }
      rowIdByItemId.set(item.id, prov.id);
      usedMidicents.add(Math.round(mc));
      continue;
    }

    const key = item.value.pitches[0] ? pitchKey(item.value.pitches[0]) : 'c:0';
    const voiceId = `pitch:${key}`;
    const existing = voiceMap.get(voiceId);
    if (existing) {
      existing.itemMidicents.push(mc);
    } else {
      pitchGroupCount += 1;
      voiceMap.set(voiceId, {
        info: {
          id: voiceId,
          label: String(pitchGroupCount),
          order: 500 + pitchGroupCount,
          marker: voiceMarkerForIndex(pitchGroupCount - 1),
          defaultMidicents: Math.round(mc),
        },
        itemMidicents: [mc],
        explicitPitch: true,
      });
      usedMidicents.add(Math.round(mc));
    }
    rowIdByItemId.set(item.id, voiceId);
  }

  // Ensure provenance-grouped voices without uniform pitches hold distinct default midicents
  const takenDefaults = new Set<number>();
  const orderedPresent = [...voiceMap.values()].sort(
    (a, b) => a.info.order - b.info.order || a.info.label.localeCompare(b.info.label)
  );
  for (const entry of orderedPresent) {
    if (!entry.explicitPitch) {
      const preferred = Math.round(entry.itemMidicents[0] ?? 6000);
      if (!takenDefaults.has(preferred)) {
        entry.info.defaultMidicents = preferred;
        takenDefaults.add(preferred);
      } else {
        const nextMc = nextFreeDefaultMidicents(takenDefaults);
        entry.info.defaultMidicents = nextMc;
        takenDefaults.add(nextMc);
      }
      usedMidicents.add(entry.info.defaultMidicents);
    } else {
      takenDefaults.add(entry.info.defaultMidicents);
    }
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
      const defaultMidicents = nextFreeDefaultMidicents(takenDefaults);
      takenDefaults.add(defaultMidicents);
      usedLabels.add(label);
      const info: RhythmVoiceInfo = {
        id,
        label,
        order: 1000 + slotNumber,
        marker: voiceMarkerForIndex(slotNumber - 1),
        defaultMidicents,
      };
      orderedPresent.push({ info, itemMidicents: [], explicitPitch: false });
    }
    slotNumber += 1;
  }

  const voices: RhythmVoiceInfo[] = [];
  const voiceByRowId = new Map<string, RhythmVoiceInfo>();
  const descriptors: Array<Omit<RollRowDescriptor, 'index'>> = orderedPresent.map((entry) => {
    const { info, itemMidicents } = entry;
    voices.push(info);
    voiceByRowId.set(info.id, info);
    let sublabel: string;
    if (itemMidicents.length === 0) {
      sublabel = pitchLabel(info.defaultMidicents);
    } else {
      const min = Math.min(...itemMidicents);
      const max = Math.max(...itemMidicents);
      sublabel =
        Math.abs(max - min) <= 1 ? pitchLabel(min) : `${pitchLabel(min)}–${pitchLabel(max)}`;
    }
    return {
      id: info.id,
      label: info.label,
      sublabel,
      tone: 'voice',
      marker: info.marker,
      pitchMidicents: info.defaultMidicents,
      pitch: pitchFromMidicents(info.defaultMidicents),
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
