import type { Operator, OperatorContext, OperatorResult } from './dataBlockOperators';
import { edoOf } from './dataBlocks/types/pitchClasses';
import type { DataItem, DataPacket } from './model';
import {
  addRational,
  multiplyRational,
  rational,
  rationalFromNumber,
  rationalToNumber,
  type Rational,
} from './musicalTime';
import {
  pitchClassGroupToArray,
  pitchGroupToArray,
  type PitchClassItemValue,
  type PitchItemValue,
} from './pitch';

const MIDI_MIN_MC = 0;
const MIDI_MAX_MC = 12700;

const refuse = (error: string): OperatorResult => ({ ok: false, error });

function parseNumericInput(raw: string | number | undefined, what: string): number | string {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : `Enter a valid number for ${what}.`;
  }
  const text = String(raw ?? '').trim();
  if (text === '') {
    return `Enter a number for ${what}.`;
  }
  const frac = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(text);
  if (frac) {
    const n = Number(frac[1]);
    const d = Number(frac[2]);
    if (d === 0 || !Number.isFinite(n / d)) {
      return `Enter a non-zero denominator for ${what}.`;
    }
    return n / d;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : `Enter a valid number for ${what}.`;
}

function parsePositiveNumber(raw: string | number | undefined, what: string): number | string {
  const value = parseNumericInput(raw, what);
  if (typeof value === 'string') {
    return value;
  }
  return value > 0 ? value : `${what.charAt(0).toUpperCase()}${what.slice(1)} must be positive.`;
}

function parseIntegerInput(raw: string | number | undefined, what: string): number | string {
  const text = String(raw ?? '').trim();
  if (!/^[+-]?\d+$/.test(text)) {
    return `Enter a whole number for ${what} (negative is allowed).`;
  }
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : `The ${what} is too large.`;
}

function parseRationalInput(raw: string | number | undefined, what: string): Rational | string {
  const text = String(raw ?? '').trim();
  const frac = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(text);
  if (frac) {
    const n = Number(frac[1]);
    const d = Number(frac[2]);
    if (d === 0 || !Number.isSafeInteger(n) || !Number.isSafeInteger(d)) {
      return `Enter a valid fraction for ${what}.`;
    }
    return rational(n, d);
  }
  const num = parseNumericInput(raw, what);
  return typeof num === 'string' ? num : rationalFromNumber(num);
}

function targetIndices(packet: DataPacket, context: OperatorContext): number[] | string {
  const ids = context.selection.ids;
  if (ids.length === 0) {
    return packet.items.map((_, index) => index);
  }
  const wanted = new Set(ids);
  const indices = packet.items
    .map((item, index) => (wanted.has(item.id) ? index : -1))
    .filter((index) => index >= 0);
  return indices.length > 0 ? indices : 'None of the selected items are in this data-block.';
}

const rotatedIndex = (index: number, amount: number, count: number) =>
  (((index - amount) % count) + count) % count;

function isRhythmPattern(packet: DataPacket): boolean {
  return packet.domain === 'rhythmPattern';
}

function patternBits(packet: DataPacket): number[] {
  return [...((packet.items[0]?.value as { bits?: number[] } | undefined)?.bits ?? [])];
}

function withPatternBits(packet: DataPacket, bits: number[]): DataPacket {
  const first = packet.items[0];
  if (!first) {
    return packet;
  }
  return {
    ...packet,
    items: [{ ...first, value: { ...(first.value as object), bits } }, ...packet.items.slice(1)],
  };
}

function withItemValue(item: DataItem, value: unknown): DataItem {
  const next: DataItem = { ...item, value };
  if (next.label !== undefined) {
    delete next.label;
  }
  return next;
}

function innerElementsOf(value: unknown): unknown[] | null {
  if (Array.isArray(value)) {
    return value;
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'pitchClasses' in value &&
    Array.isArray((value as { pitchClasses?: unknown }).pitchClasses)
  ) {
    return (value as { pitchClasses: unknown[] }).pitchClasses;
  }
  return null;
}

function replaceInnerElements(value: unknown, nextElements: unknown[]): unknown {
  if (Array.isArray(value)) {
    return nextElements;
  }
  return { ...(value as object), pitchClasses: nextElements };
}

function hasAnyMultiItem(packet: DataPacket): boolean {
  return (
    packet.items.length > 1 ||
    packet.items.some((item) => (innerElementsOf(item.value)?.length ?? 0) > 1)
  );
}

const SCOPE_PARAM = {
  id: 'scope',
  label: 'Scope',
  type: 'choice' as const,
  default: 'rows',
  options: [
    { value: 'rows', label: 'Rows' },
    { value: 'within', label: 'Within rows' },
  ],
};

function listReverseOperator(group: string, applies: (packet: DataPacket) => boolean): Operator {
  return {
    id: 'reverse-order',
    label: 'Reverse order',
    group,
    params: [SCOPE_PARAM],
    applies,
    run(packet, context, params) {
      if (isRhythmPattern(packet)) {
        const bits = patternBits(packet);
        if (bits.length < 2) {
          return { ok: true, packet };
        }
        return { ok: true, packet: withPatternBits(packet, [...bits].reverse()) };
      }
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      if (params.scope === 'within') {
        const chosen = new Set(indices);
        let anyChanged = false;
        const nextItems = packet.items.map((item, idx) => {
          if (!chosen.has(idx)) {
            return item;
          }
          const inner = innerElementsOf(item.value);
          if (!inner || inner.length < 2) {
            return item;
          }
          anyChanged = true;
          return withItemValue(item, replaceInnerElements(item.value, [...inner].reverse()));
        });
        return anyChanged
          ? { ok: true, packet: { ...packet, items: nextItems } }
          : refuse('No selected row contains 2 or more entries to reverse.');
      }
      if (indices.length < 2) {
        return context.selection.ids.length > 0
          ? refuse('Select at least 2 items (or switch to Within rows / clear selection).')
          : { ok: true, packet };
      }
      const nextItems = [...packet.items];
      for (let i = 0; i < indices.length; i += 1) {
        nextItems[indices[i]] = packet.items[indices[indices.length - 1 - i]];
      }
      return { ok: true, packet: { ...packet, items: nextItems } };
    },
  };
}

function listRotateOperator(group: string, applies: (packet: DataPacket) => boolean): Operator {
  return {
    id: 'rotate-values',
    label: 'Rotate values',
    group,
    params: [{ id: 'amount', label: 'Slots', type: 'integer', default: 1 }, SCOPE_PARAM],
    applies,
    run(packet, context, params) {
      const amount = parseIntegerInput(params.amount ?? 1, 'rotation');
      if (typeof amount === 'string') {
        return refuse(amount);
      }
      if (isRhythmPattern(packet)) {
        const bits = patternBits(packet);
        if (bits.length < 2 || amount % bits.length === 0) {
          return { ok: true, packet };
        }
        const nextBits = bits.map((_, i) => bits[rotatedIndex(i, amount, bits.length)]);
        return { ok: true, packet: withPatternBits(packet, nextBits) };
      }
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      if (params.scope === 'within') {
        const chosen = new Set(indices);
        let eligible = false;
        let anyChanged = false;
        const nextItems = packet.items.map((item, idx) => {
          if (!chosen.has(idx)) {
            return item;
          }
          const inner = innerElementsOf(item.value);
          if (!inner || inner.length < 2) {
            return item;
          }
          eligible = true;
          if (amount % inner.length === 0) {
            return item;
          }
          anyChanged = true;
          const rotated = inner.map((_, i) => inner[rotatedIndex(i, amount, inner.length)]);
          return withItemValue(item, replaceInnerElements(item.value, rotated));
        });
        if (!eligible) {
          return refuse('No selected row contains 2 or more entries to rotate.');
        }
        return anyChanged
          ? { ok: true, packet: { ...packet, items: nextItems } }
          : { ok: true, packet };
      }
      if (indices.length < 2) {
        return context.selection.ids.length > 0
          ? refuse('Select at least 2 items (or switch to Within rows / clear selection).')
          : { ok: true, packet };
      }
      if (amount % indices.length === 0) {
        return { ok: true, packet };
      }
      const nextItems = [...packet.items];
      for (let i = 0; i < indices.length; i += 1) {
        nextItems[indices[i]] = packet.items[indices[rotatedIndex(i, amount, indices.length)]];
      }
      return { ok: true, packet: { ...packet, items: nextItems } };
    },
  };
}

function listDuplicateOperator(
  applies: (packet: DataPacket) => boolean,
  onWholePacket?: (packet: DataPacket) => DataPacket
): Operator {
  return {
    id: 'duplicate',
    label: 'Duplicate',
    group: 'Clipboard',
    params: [],
    applies,
    run(packet, context) {
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      if (indices.length === 0) {
        return refuse('Nothing to duplicate.');
      }
      const clones: DataItem[] = indices.map((idx) => ({
        ...packet.items[idx],
        id: context.newId(),
      }));
      const insertAt = indices[indices.length - 1] + 1;
      const nextItems = [
        ...packet.items.slice(0, insertAt),
        ...clones,
        ...packet.items.slice(insertAt),
      ];
      let nextPacket: DataPacket = { ...packet, items: nextItems };
      if (context.selection.ids.length === 0 && onWholePacket) {
        nextPacket = onWholePacket(nextPacket);
      }
      return {
        ok: true,
        packet: nextPacket,
        selection: { ids: clones.map((item) => item.id), range: null },
      };
    },
  };
}

// --- Rhythm (`rhythm`) ---------------------------------------------------------------------------

const isRhythmDurationList = (packet: DataPacket) =>
  packet.kind === 'list' && packet.domain === 'duration';

const hasMultipleRhythmEntries = (packet: DataPacket) =>
  (isRhythmDurationList(packet) && packet.items.length > 1) ||
  (isRhythmPattern(packet) && patternBits(packet).length > 1);

function scaleRhythmFrame(packet: DataPacket, factor: number): DataPacket {
  if (!packet.frame) {
    return packet;
  }
  const extent =
    typeof packet.frame.extent === 'number' ? packet.frame.extent * factor : packet.frame.extent;
  const musicalExtent = packet.frame.musicalExtent
    ? {
        ...packet.frame.musicalExtent,
        quarterNotes: rationalFromNumber(
          rationalToNumber(packet.frame.musicalExtent.quarterNotes) * factor
        ),
      }
    : undefined;
  return {
    ...packet,
    frame: {
      ...packet.frame,
      extent,
      ...(musicalExtent ? { musicalExtent } : {}),
    },
  };
}

export const rhythmOperators: readonly Operator[] = [
  {
    id: 'scale',
    label: 'Scale',
    group: 'Time',
    params: [{ id: 'factor', label: 'Factor', type: 'number', default: 2 }],
    applies: (packet) => isRhythmDurationList(packet) && packet.items.length > 0,
    run(packet, context, params) {
      const factor = parsePositiveNumber(params.factor, 'scale factor');
      if (typeof factor === 'string') {
        return refuse(factor);
      }
      if (factor === 1) {
        return { ok: true, packet };
      }
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      const chosen = new Set(indices);
      const nextItems = packet.items.map((item, idx) =>
        chosen.has(idx) ? { ...item, value: Number(item.value) * factor } : item
      );
      let next: DataPacket = { ...packet, items: nextItems };
      if (context.selection.ids.length === 0) {
        next = scaleRhythmFrame(next, factor);
      }
      return { ok: true, packet: next };
    },
  },
  listReverseOperator('Time', hasMultipleRhythmEntries),
  listRotateOperator('Time', hasMultipleRhythmEntries),
  {
    id: 'equal-duration',
    label: 'Make all durations equal',
    group: 'Values',
    params: [{ id: 'duration', label: 'Length', type: 'duration', optional: true }],
    applies: (packet) => isRhythmDurationList(packet) && packet.items.length > 0,
    run(packet, context, params) {
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      let targetDuration: number;
      if (params.duration === undefined || String(params.duration).trim() === '') {
        const firstAttack = indices
          .map((idx) => Number(packet.items[idx].value))
          .find((val) => Number.isFinite(val) && val > 0);
        if (firstAttack === undefined) {
          return refuse('No positive attack duration to match.');
        }
        targetDuration = firstAttack;
      } else {
        const parsed = parsePositiveNumber(params.duration, 'duration');
        if (typeof parsed === 'string') {
          return refuse(parsed);
        }
        targetDuration = parsed;
      }
      const chosen = new Set(indices);
      let changed = false;
      const nextItems = packet.items.map((item, idx) => {
        if (!chosen.has(idx)) {
          return item;
        }
        const current = Number(item.value);
        if (!(current > 0) || current === targetDuration) {
          return item;
        }
        changed = true;
        return { ...item, value: targetDuration };
      });
      return changed ? { ok: true, packet: { ...packet, items: nextItems } } : { ok: true, packet };
    },
  },
  listDuplicateOperator(
    (packet) => isRhythmDurationList(packet) && packet.items.length > 0,
    (packet) => scaleRhythmFrame(packet, 2)
  ),
];

// --- Pitch set (`pitch-set`) ---------------------------------------------------------------------

const isPitchSetList = (packet: DataPacket) => packet.kind === 'list' && packet.domain === 'pitch';

function mapPitchItem(
  value: PitchItemValue,
  fn: (midicents: number) => number
): { value: PitchItemValue; outOfRange: boolean } {
  const list = pitchGroupToArray(value).map(fn);
  if (list.some((mc) => !Number.isFinite(mc) || mc < MIDI_MIN_MC || mc > MIDI_MAX_MC)) {
    return { value, outOfRange: true };
  }
  return { value: Array.isArray(value) ? list : list[0], outOfRange: false };
}

export const pitchSetOperators: readonly Operator[] = [
  {
    id: 'transpose',
    label: 'Transpose',
    group: 'Pitch',
    params: [{ id: 'semitones', label: 'Semitones', type: 'number', default: 1 }],
    applies: (packet) => isPitchSetList(packet) && packet.items.length > 0,
    run(packet, context, params) {
      const semitones = parseNumericInput(params.semitones, 'semitones');
      if (typeof semitones === 'string') {
        return refuse(semitones);
      }
      if (semitones === 0) {
        return { ok: true, packet };
      }
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      const chosen = new Set(indices);
      const deltaMc = semitones * 100;
      const nextItems: DataItem[] = [];
      for (let i = 0; i < packet.items.length; i += 1) {
        const item = packet.items[i];
        if (!chosen.has(i)) {
          nextItems.push(item);
          continue;
        }
        const mapped = mapPitchItem(item.value as PitchItemValue, (mc) => mc + deltaMc);
        if (mapped.outOfRange) {
          return refuse('That transposition would leave the MIDI pitch range.');
        }
        nextItems.push(withItemValue(item, mapped.value));
      }
      return { ok: true, packet: { ...packet, items: nextItems } };
    },
  },
  {
    id: 'invert',
    label: 'Invert',
    group: 'Pitch',
    params: [{ id: 'axis', label: 'Axis', type: 'number', optional: true }],
    applies: (packet) => isPitchSetList(packet) && packet.items.length > 0,
    run(packet, context, params) {
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      let axisMc: number;
      if (params.axis === undefined || String(params.axis).trim() === '') {
        const all = indices.flatMap((idx) =>
          pitchGroupToArray(packet.items[idx].value as PitchItemValue)
        );
        if (context.selection.ids.length > 0 && all.length < 2) {
          return refuse(
            'Select at least 2 pitches (or clear selection) to invert around the middle.'
          );
        }
        axisMc = (Math.min(...all) + Math.max(...all)) / 2;
      } else {
        const parsed = parseNumericInput(params.axis, 'inversion axis');
        if (typeof parsed === 'string') {
          return refuse(parsed);
        }
        axisMc = parsed;
      }
      const chosen = new Set(indices);
      const nextItems: DataItem[] = [];
      for (let i = 0; i < packet.items.length; i += 1) {
        const item = packet.items[i];
        if (!chosen.has(i)) {
          nextItems.push(item);
          continue;
        }
        const mapped = mapPitchItem(item.value as PitchItemValue, (mc) => 2 * axisMc - mc);
        if (mapped.outOfRange) {
          return refuse('That inversion would leave the MIDI pitch range.');
        }
        nextItems.push(withItemValue(item, mapped.value));
      }
      return { ok: true, packet: { ...packet, items: nextItems } };
    },
  },
  listReverseOperator('Pitch', (packet) => isPitchSetList(packet) && hasAnyMultiItem(packet)),
  listRotateOperator('Pitch', (packet) => isPitchSetList(packet) && hasAnyMultiItem(packet)),
  listDuplicateOperator((packet) => isPitchSetList(packet) && packet.items.length > 0),
];

// --- Pitch classes (`pitch-classes`) -------------------------------------------------------------

const wrapMod = (value: number, mod: number) => ((value % mod) + mod) % mod;

function mapPitchClassPacket(
  packet: DataPacket,
  indices: readonly number[],
  fn: (pc: number, edo: number) => number
): DataPacket {
  const edo = edoOf(packet);
  const chosen = new Set(indices);
  const nextItems = packet.items.map((item, idx) => {
    if (!chosen.has(idx)) {
      return item;
    }
    if (packet.kind === 'events') {
      const val = item.value as { pitchClasses: number[] };
      return withItemValue(item, {
        ...val,
        pitchClasses: val.pitchClasses.map((pc) => wrapMod(fn(pc, edo), edo)),
      });
    }
    const raw = item.value as PitchClassItemValue;
    const mapped = pitchClassGroupToArray(raw).map((pc) => wrapMod(fn(pc, edo), edo));
    return withItemValue(item, Array.isArray(raw) ? mapped : mapped[0]);
  });
  return { ...packet, items: nextItems };
}

export const pitchClassOperators: readonly Operator[] = [
  {
    id: 'transpose',
    label: 'Transpose',
    group: 'Pitch',
    params: [{ id: 'semitones', label: 'Steps', type: 'integer', default: 1 }],
    applies: (packet) => packet.domain === 'pitchClass' && packet.items.length > 0,
    run(packet, context, params) {
      const steps = parseIntegerInput(params.semitones, 'transposition steps');
      if (typeof steps === 'string') {
        return refuse(steps);
      }
      if (steps === 0) {
        return { ok: true, packet };
      }
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      return {
        ok: true,
        packet: mapPitchClassPacket(packet, indices, (pc) => pc + steps),
      };
    },
  },
  {
    id: 'invert',
    label: 'Invert',
    group: 'Pitch',
    params: [{ id: 'axis', label: 'Axis', type: 'integer', optional: true }],
    applies: (packet) => packet.domain === 'pitchClass' && packet.items.length > 0,
    run(packet, context, params) {
      let axis = 0;
      if (params.axis !== undefined && String(params.axis).trim() !== '') {
        const parsed = parseIntegerInput(params.axis, 'inversion axis');
        if (typeof parsed === 'string') {
          return refuse(parsed);
        }
        axis = parsed;
      }
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      return {
        ok: true,
        packet: mapPitchClassPacket(packet, indices, (pc) => 2 * axis - pc),
      };
    },
  },
  listReverseOperator(
    'Pitch',
    (packet) =>
      (packet.kind === 'list' || packet.kind === 'events') &&
      packet.domain === 'pitchClass' &&
      hasAnyMultiItem(packet)
  ),
  listRotateOperator(
    'Pitch',
    (packet) =>
      (packet.kind === 'list' || packet.kind === 'events') &&
      packet.domain === 'pitchClass' &&
      hasAnyMultiItem(packet)
  ),
  listDuplicateOperator(
    (packet) => packet.kind === 'list' && packet.domain === 'pitchClass' && packet.items.length > 0
  ),
];

// --- Values (`values`) ---------------------------------------------------------------------------

function asRational(value: unknown): Rational | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return rationalFromNumber(value);
  }
  const obj = value as { numerator?: unknown; denominator?: unknown } | null;
  if (
    typeof obj?.numerator === 'number' &&
    typeof obj?.denominator === 'number' &&
    obj.denominator !== 0
  ) {
    return rational(obj.numerator, obj.denominator);
  }
  return null;
}

function mapNumericValue(
  value: unknown,
  fn: (n: Rational) => Rational,
  domain: DataPacket['domain']
): { value: unknown; changed: boolean } {
  if (Array.isArray(value)) {
    let anyChanged = false;
    const mapped = value.map((entry) => {
      const sub = mapNumericValue(entry, fn, domain);
      if (sub.changed) {
        anyChanged = true;
      }
      return sub.value;
    });
    return { value: anyChanged ? mapped : value, changed: anyChanged };
  }
  const current = asRational(value);
  if (!current) {
    return { value, changed: false };
  }
  const nextRational = fn(current);
  const nextValue =
    domain === 'rational' ? nextRational : Math.round(rationalToNumber(nextRational));
  const changed =
    domain === 'rational'
      ? nextRational.numerator !== current.numerator ||
        nextRational.denominator !== current.denominator
      : nextValue !== value;
  return { value: changed ? nextValue : value, changed };
}

const isValuesPacket = (packet: DataPacket) =>
  (packet.kind === 'list' || packet.kind === 'value') &&
  (packet.domain === 'integer' || packet.domain === 'rational');

export const valuesOperators: readonly Operator[] = [
  {
    id: 'scale',
    label: 'Scale',
    group: 'Values',
    params: [{ id: 'factor', label: 'Factor', type: 'number', default: 2 }],
    applies: (packet) => isValuesPacket(packet) && packet.items.length > 0,
    run(packet, context, params) {
      const factor = parseRationalInput(params.factor, 'scale factor');
      if (typeof factor === 'string') {
        return refuse(factor);
      }
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      const chosen = new Set(indices);
      let anyChanged = false;
      const nextItems = packet.items.map((item, idx) => {
        if (!chosen.has(idx)) {
          return item;
        }
        const mapped = mapNumericValue(
          item.value,
          (current) => multiplyRational(current, factor),
          packet.domain
        );
        if (!mapped.changed) {
          return item;
        }
        anyChanged = true;
        return withItemValue(item, mapped.value);
      });
      return anyChanged
        ? { ok: true, packet: { ...packet, items: nextItems } }
        : { ok: true, packet };
    },
  },
  {
    id: 'offset',
    label: 'Offset',
    group: 'Values',
    params: [{ id: 'amount', label: 'Amount', type: 'number', default: 1 }],
    presets: [
      { label: '−1', ariaLabel: 'Offset minus 1', params: { amount: -1 } },
      { label: '+1', ariaLabel: 'Offset plus 1', params: { amount: 1 } },
    ],
    applies: (packet) => isValuesPacket(packet) && packet.items.length > 0,
    run(packet, context, params) {
      const amount = parseRationalInput(params.amount, 'offset amount');
      if (typeof amount === 'string') {
        return refuse(amount);
      }
      const indices = targetIndices(packet, context);
      if (typeof indices === 'string') {
        return refuse(indices);
      }
      const chosen = new Set(indices);
      let anyChanged = false;
      const nextItems = packet.items.map((item, idx) => {
        if (!chosen.has(idx)) {
          return item;
        }
        const mapped = mapNumericValue(
          item.value,
          (current) => addRational(current, amount),
          packet.domain
        );
        if (!mapped.changed) {
          return item;
        }
        anyChanged = true;
        return withItemValue(item, mapped.value);
      });
      return anyChanged
        ? { ok: true, packet: { ...packet, items: nextItems } }
        : { ok: true, packet };
    },
  },
  listReverseOperator('Values', (packet) => packet.kind === 'list' && hasAnyMultiItem(packet)),
  listRotateOperator('Values', (packet) => packet.kind === 'list' && hasAnyMultiItem(packet)),
  listDuplicateOperator((packet) => packet.kind === 'list' && packet.items.length > 0),
];

// --- Generic List (`list`) -----------------------------------------------------------------------

export const listOperators: readonly Operator[] = [
  listReverseOperator('Values', (packet) => packet.kind === 'list' && hasAnyMultiItem(packet)),
  listRotateOperator('Values', (packet) => packet.kind === 'list' && hasAnyMultiItem(packet)),
  listDuplicateOperator((packet) => packet.kind === 'list' && packet.items.length > 0),
];

// --- Bank (`bank`, lists of lists) ---------------------------------------------------------------

export const bankOperators: readonly Operator[] = [
  listReverseOperator('Values', (packet) => packet.kind === 'bank' && hasAnyMultiItem(packet)),
  listRotateOperator('Values', (packet) => packet.kind === 'bank' && hasAnyMultiItem(packet)),
  listDuplicateOperator((packet) => packet.kind === 'bank' && packet.items.length > 0),
];
