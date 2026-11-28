import type { Pitch } from './pitch';
import {
  NOTATION_ROOTS,
  formatSagittal13Pitch,
  formatSagittal13PitchClass,
  formatSpartanPitch,
  formatSpartanPitchClass,
  type NotationRoot,
} from './sagittal';

export { NOTATION_ROOTS, type NotationRoot };

export const NOTATION_IDS = ['default', 'sagittal-spartan', 'sagittal-13lim'] as const;
export type NotationId = (typeof NOTATION_IDS)[number];

export interface NotationSystem {
  readonly id: NotationId;
  readonly label: string;
  readonly description: string;
  /** Returns a formatted pitch string, or `null` to defer to the caller's default formatter. */
  formatPitch(pitch: Pitch, root?: NotationRoot): string | null;
  /** Returns a formatted pitch-class string, or `null` to defer to the caller's default formatter. */
  formatPitchClass(pc: number, edo: number, root?: NotationRoot): string | null;
}

export const NOTATION_SYSTEMS: readonly NotationSystem[] = [
  {
    id: 'default',
    label: 'Default',
    description: 'Standard Hrifa 12-EDO / meantone / ratio labels.',
    formatPitch: () => null,
    formatPitchClass: () => null,
  },
  {
    id: 'sagittal-spartan',
    label: 'Sagittal (Spartan)',
    description: 'Core Spartan Sagittal microtonal accidentals via SMuFL BravuraText.',
    formatPitch: formatSpartanPitch,
    formatPitchClass: formatSpartanPitchClass,
  },
  {
    id: 'sagittal-13lim',
    label: 'Sagittal (13-limit)',
    description: 'Exact 13-limit prime-factorized Sagittal (Spartan + Athenian SMuFL glyphs).',
    formatPitch: formatSagittal13Pitch,
    formatPitchClass: formatSagittal13PitchClass,
  },
];

const BY_ID = new Map<NotationId, NotationSystem>(NOTATION_SYSTEMS.map((sys) => [sys.id, sys]));

export function isNotationId(value: unknown): value is NotationId {
  return typeof value === 'string' && (NOTATION_IDS as readonly string[]).includes(value);
}

export function isNotationRoot(value: unknown): value is NotationRoot {
  return typeof value === 'string' && (NOTATION_ROOTS as readonly string[]).includes(value);
}

export function getNotationSystem(id: NotationId): NotationSystem {
  return BY_ID.get(id) ?? NOTATION_SYSTEMS[0];
}

export function formatNotationPitch(
  pitch: Pitch,
  id: NotationId,
  root: NotationRoot = 'C'
): string | null {
  return getNotationSystem(id).formatPitch(pitch, root);
}

export function formatNotationPitchClass(
  pc: number,
  edo: number,
  id: NotationId,
  root: NotationRoot = 'C'
): string | null {
  return getNotationSystem(id).formatPitchClass(pc, edo, root);
}
