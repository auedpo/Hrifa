import { pitchToCents, type Pitch } from './pitch';

export const NOTATION_ROOTS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
export type NotationRoot = (typeof NOTATION_ROOTS)[number];

interface NaturalNominal {
  letter: NotationRoot;
  fifth: number;
  cents: number;
  semitone: number;
}

const PYTHAGOREAN_NATURALS: readonly NaturalNominal[] = [
  { letter: 'F', fifth: -1, cents: 1200 * Math.log2(4 / 3), semitone: 5 },
  { letter: 'C', fifth: 0, cents: 0, semitone: 0 },
  { letter: 'G', fifth: 1, cents: 1200 * Math.log2(3 / 2), semitone: 7 },
  { letter: 'D', fifth: 2, cents: 1200 * Math.log2(9 / 8), semitone: 2 },
  { letter: 'A', fifth: 3, cents: 1200 * Math.log2(27 / 16), semitone: 9 },
  { letter: 'E', fifth: 4, cents: 1200 * Math.log2(81 / 64), semitone: 4 },
  { letter: 'B', fifth: 5, cents: 1200 * Math.log2(243 / 128), semitone: 11 },
];

const BY_LETTER = new Map<NotationRoot, NaturalNominal>(
  PYTHAGOREAN_NATURALS.map((n) => [n.letter, n])
);

const BY_FIFTH = new Map<number, NaturalNominal>(PYTHAGOREAN_NATURALS.map((n) => [n.fifth, n]));

const C_NATURAL: NaturalNominal = PYTHAGOREAN_NATURALS[1];

function letterRef(root: NotationRoot): NaturalNominal {
  return BY_LETTER.get(root) ?? C_NATURAL;
}

function fifthRef(naturalFifth: number): NaturalNominal {
  return BY_FIFTH.get(naturalFifth) ?? C_NATURAL;
}

const APOTOME_CENTS = 1200 * Math.log2(2187 / 2048); // ~113.685c

interface SagittalBand {
  maxAbsCents: number;
  up: string;
  down: string;
}

/**
 * Core Spartan Sagittal accidental bands (SMuFL U+E300..U+E319), ordered by increasing absolute
 * cent deviation from a Pythagorean natural nominal.
 */
const SPARTAN_BANDS: readonly SagittalBand[] = [
  { maxAbsCents: 3.0, up: '', down: '' },
  { maxAbsCents: 14.0, up: '\uE300', down: '\uE301' }, // 5v7k (~5.8c)
  { maxAbsCents: 24.4, up: '\uE302', down: '\uE303' }, // 5C (~21.5c syntonic comma)
  { maxAbsCents: 34.2, up: '\uE304', down: '\uE305' }, // 7C (~27.3c septimal comma)
  { maxAbsCents: 45.0, up: '\uE306', down: '\uE307' }, // 25S (~41.1c small diesis)
  { maxAbsCents: 51.0, up: '\uE308', down: '\uE309' }, // 35M (~48.8c medium diesis)
  { maxAbsCents: 56.8, up: '\uE30A', down: '\uE30B' }, // 11M (~53.3c quarter-tone)
  { maxAbsCents: 62.7, up: '\uE30C', down: '\uE30D' }, // 11L (~60.4c)
  { maxAbsCents: 68.8, up: '\uE30E', down: '\uE30F' }, // 35L (~65.0c)
  { maxAbsCents: 79.5, up: '\uE310', down: '\uE311' }, // #25S-down / b25S-up (~72.6c)
  { maxAbsCents: 89.3, up: '\uE312', down: '\uE313' }, // #7C-down / b7C-up (~86.4c)
  { maxAbsCents: 100.0, up: '\uE314', down: '\uE315' }, // #5C-down / b5C-up (~92.2c)
  { maxAbsCents: 110.7, up: '\uE316', down: '\uE317' }, // #5v7k-down / b5v7k-up (~107.8c)
  { maxAbsCents: Number.POSITIVE_INFINITY, up: '\uE318', down: '\uE319' }, // # / b (~113.7c apotome)
];

/**
 * Extended 13-limit Sagittal bands (Spartan U+E300..U+E327 + Athenian U+E340..U+E34D) covering
 * 0c..175c for 2, 3, 5, 7, 11, 13-limit JI and dense EDOs.
 */
const SAGITTAL_13_BANDS: readonly SagittalBand[] = [
  { maxAbsCents: 2.5, up: '', down: '' },
  { maxAbsCents: 8.5, up: '\uE300', down: '\uE301' }, // 5v7k (~5.8c)
  { maxAbsCents: 12.5, up: '\uE340', down: '\uE341' }, // 7v11k (~10.9c)
  { maxAbsCents: 17.5, up: '\uE344', down: '\uE345' }, // 55C (~15.8c)
  { maxAbsCents: 24.4, up: '\uE302', down: '\uE303' }, // 5C (~21.5c)
  { maxAbsCents: 30.5, up: '\uE304', down: '\uE305' }, // 7C (~27.3c)
  { maxAbsCents: 36.5, up: '\uE346', down: '\uE347' }, // 7v11C (~32.8c)
  { maxAbsCents: 45.0, up: '\uE306', down: '\uE307' }, // 25S (~41.1c)
  { maxAbsCents: 51.0, up: '\uE308', down: '\uE309' }, // 35M (~48.8c)
  { maxAbsCents: 56.8, up: '\uE30A', down: '\uE30B' }, // 11M (~53.3c)
  { maxAbsCents: 62.7, up: '\uE30C', down: '\uE30D' }, // 11L (~60.4c)
  { maxAbsCents: 68.8, up: '\uE30E', down: '\uE30F' }, // 35L (~65.0c)
  { maxAbsCents: 77.5, up: '\uE310', down: '\uE311' }, // #25S-down / b25S-up (~72.6c)
  { maxAbsCents: 83.5, up: '\uE34C', down: '\uE34D' }, // #7v11C-down / b7v11C-up (~80.9c)
  { maxAbsCents: 89.3, up: '\uE312', down: '\uE313' }, // #7C-down / b7C-up (~86.4c)
  { maxAbsCents: 100.0, up: '\uE314', down: '\uE315' }, // #5C-down / b5C-up (~92.2c)
  { maxAbsCents: 110.7, up: '\uE316', down: '\uE317' }, // #5v7k-down / b5v7k-up (~107.8c)
  { maxAbsCents: 116.6, up: '\uE318', down: '\uE319' }, // # / b (~113.7c)
  { maxAbsCents: 127.0, up: '\uE31C', down: '\uE31D' }, // #5v7k-up / b5v7k-down (~119.5c)
  { maxAbsCents: 138.1, up: '\uE31E', down: '\uE31F' }, // #5C-up / b5C-down (~135.2c)
  { maxAbsCents: 148.0, up: '\uE320', down: '\uE321' }, // #7C-up / b7C-down (~140.9c)
  { maxAbsCents: 158.6, up: '\uE322', down: '\uE323' }, // #25S-up / b25S-down (~154.8c)
  { maxAbsCents: 164.7, up: '\uE324', down: '\uE325' }, // #35M-up / b35M-down (~162.5c)
  { maxAbsCents: Number.POSITIVE_INFINITY, up: '\uE326', down: '\uE327' }, // #11M-up / b11M-down (~167.0c)
];

const SAGITTAL_12EDO_PCS = [
  'C',
  'C\uE318',
  'D',
  'E\uE319',
  'E',
  'F',
  'F\uE318',
  'G',
  'A\uE319',
  'A',
  'B\uE319',
  'B',
] as const;

function glyphFromBands(deltaCents: number, bands: readonly SagittalBand[]): string {
  const abs = Math.abs(deltaCents);
  for (const band of bands) {
    if (abs < band.maxAbsCents) {
      return deltaCents >= 0 ? band.up : band.down;
    }
  }
  const last = bands[bands.length - 1];
  return deltaCents >= 0 ? last.up : last.down;
}

function spellCents(
  totalCents: number,
  bands: readonly SagittalBand[]
): { letter: NotationRoot; glyph: string; octave: number } {
  const baseOctave = Math.floor(totalCents / 1200);
  let best: { letter: NotationRoot; delta: number; octave: number } | null = null;
  for (let oct = baseOctave - 1; oct <= baseOctave + 1; oct += 1) {
    for (const natural of PYTHAGOREAN_NATURALS) {
      const targetCents = oct * 1200 + natural.cents;
      const delta = totalCents - targetCents;
      if (!best || Math.abs(delta) < Math.abs(best.delta)) {
        best = { letter: natural.letter, delta, octave: oct };
      }
    }
  }
  if (!best) {
    return { letter: 'C', glyph: '', octave: 4 + baseOctave };
  }
  return {
    letter: best.letter,
    glyph: glyphFromBands(best.delta, bands),
    octave: 4 + best.octave,
  };
}

function format12EdoPitch(step: number, root: NotationRoot): string {
  const shifted = step + letterRef(root).semitone;
  const oct = Math.floor(shifted / 12);
  const pc = ((shifted % 12) + 12) % 12;
  return `${SAGITTAL_12EDO_PCS[pc]}${4 + oct}`;
}

function format12EdoPitchClass(pc: number, root: NotationRoot): string {
  const shifted = pc + letterRef(root).semitone;
  const normalized = ((shifted % 12) + 12) % 12;
  return SAGITTAL_12EDO_PCS[normalized];
}

function modFloor(value: number, divisor: number): number {
  return value - divisor * Math.floor(value / divisor);
}

function spellMonzo13(pitch: Extract<Pitch, { kind: 'monzo' }>, root: NotationRoot): string | null {
  for (const [primeStr, exp] of Object.entries(pitch.monzo)) {
    if (exp !== 0 && Number(primeStr) > 13) {
      return null;
    }
  }
  const ref = letterRef(root);
  const e3 = pitch.monzo['3'] ?? 0;
  const e5 = pitch.monzo['5'] ?? 0;
  const e7 = pitch.monzo['7'] ?? 0;
  const e11 = pitch.monzo['11'] ?? 0;
  const e13 = pitch.monzo['13'] ?? 0;

  const fifth = ref.fifth + e3 + 4 * e5 - 2 * e7 - e11 + 3 * e13;
  const accidentalCount = Math.floor((fifth + 1) / 7);
  const naturalFifth = modFloor(fifth + 1, 7) - 1;
  const natural = fifthRef(naturalFifth);

  const totalCents = pitchToCents(pitch) + ref.cents;
  const expectedDelta = accidentalCount * APOTOME_CENTS;
  const baseOctave = Math.floor((totalCents - natural.cents) / 1200);
  let bestOctave = baseOctave;
  let bestDelta = totalCents - (baseOctave * 1200 + natural.cents);
  for (let oct = baseOctave - 1; oct <= baseOctave + 1; oct += 1) {
    const delta = totalCents - (oct * 1200 + natural.cents);
    if (Math.abs(delta - expectedDelta) < Math.abs(bestDelta - expectedDelta)) {
      bestDelta = delta;
      bestOctave = oct;
    }
  }
  if (Math.abs(bestDelta) > 175) {
    return null;
  }
  return `${natural.letter}${glyphFromBands(bestDelta, SAGITTAL_13_BANDS)}${4 + bestOctave}`;
}

/**
 * Formats an exact canonical `Pitch` using Spartan Sagittal accidentals (SMuFL U+E300..U+E319).
 */
export function formatSpartanPitch(pitch: Pitch, root: NotationRoot = 'C'): string {
  if (pitch.kind === 'edo' && pitch.edo === 12) {
    return format12EdoPitch(pitch.step, root);
  }
  const refCents = letterRef(root).cents;
  const { letter, glyph, octave } = spellCents(pitchToCents(pitch) + refCents, SPARTAN_BANDS);
  return `${letter}${glyph}${octave}`;
}

/**
 * Formats a pitch class (`0..edo-1`) using Spartan Sagittal accidentals without octave number.
 */
export function formatSpartanPitchClass(pc: number, edo: number, root: NotationRoot = 'C'): string {
  const safeEdo = Math.max(1, Math.round(edo));
  const step = ((pc % safeEdo) + safeEdo) % safeEdo;
  if (safeEdo === 12) {
    return format12EdoPitchClass(step, root);
  }
  const refCents = letterRef(root).cents;
  const { letter, glyph } = spellCents((step * 1200) / safeEdo + refCents, SPARTAN_BANDS);
  return `${letter}${glyph}`;
}

/**
 * Formats an exact canonical `Pitch` using 13-limit Sagittal (Spartan + Athenian SMuFL glyphs),
 * with exact prime-factorization fifth spelling for `<= 13`-limit monzos.
 */
export function formatSagittal13Pitch(pitch: Pitch, root: NotationRoot = 'C'): string {
  if (pitch.kind === 'edo' && pitch.edo === 12) {
    return format12EdoPitch(pitch.step, root);
  }
  if (pitch.kind === 'monzo') {
    const monzoSpelled = spellMonzo13(pitch, root);
    if (monzoSpelled !== null) {
      return monzoSpelled;
    }
  }
  const refCents = letterRef(root).cents;
  const { letter, glyph, octave } = spellCents(pitchToCents(pitch) + refCents, SAGITTAL_13_BANDS);
  return `${letter}${glyph}${octave}`;
}

/**
 * Formats a pitch class (`0..edo-1`) using 13-limit Sagittal accidentals without octave number.
 */
export function formatSagittal13PitchClass(
  pc: number,
  edo: number,
  root: NotationRoot = 'C'
): string {
  const safeEdo = Math.max(1, Math.round(edo));
  const step = ((pc % safeEdo) + safeEdo) % safeEdo;
  if (safeEdo === 12) {
    return format12EdoPitchClass(step, root);
  }
  const refCents = letterRef(root).cents;
  const { letter, glyph } = spellCents((step * 1200) / safeEdo + refCents, SAGITTAL_13_BANDS);
  return `${letter}${glyph}`;
}
