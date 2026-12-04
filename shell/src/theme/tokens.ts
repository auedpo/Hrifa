import type { MantineColorsTuple } from '@mantine/core';
import { apcaContrast } from './contrast';
import { defaultMarkerHues, defaultMarkerRamp, type MarkerHues, type MarkerRamp } from './markers';

export type ColorShade = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type PrimaryRampCurve = 'even' | 'soft' | 'dramatic';

export interface PrimaryRamp {
  core: string;
  contrast: number;
  curve: PrimaryRampCurve;
  endpointChroma: number;
}

export interface ThemeTokens {
  white: string;
  black: string;
  gray: MantineColorsTuple;
  dark: MantineColorsTuple;
  primary: MantineColorsTuple;
  primaryShade: { light: ColorShade; dark: ColorShade };
  primaryRamp: PrimaryRamp;
  markerHues: MarkerHues;
  markerRamp: MarkerRamp;
}

type StoredThemeTokens = Omit<ThemeTokens, 'primaryRamp' | 'markerHues' | 'markerRamp'> & {
  primaryRamp?: PrimaryRamp;
  markerHues?: MarkerHues;
  markerRamp?: MarkerRamp;
};

export const themeTokensStorageKey = 'shell.theme-tokens.v1';

/** Public neutral-scale labels, ordered lightest to darkest. */
export const neutralScaleSteps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900] as const;

export type StudioMarkHue =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'violet'
  | 'pink';

export const STUDIO_MARK_HUES: readonly StudioMarkHue[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'blue',
  'violet',
  'pink',
];

/**
 * Single source of truth for studio domain marks (`--mark-<hue>`), tuned to sit on a uniform
 * contrast-balanced matte plane on Warm Graphite (dark) and Warm Alabaster (light) — replacing
 * Radix Step-11 pastel/neon marks while leaving `--rx-<hue>-<step>` intact for scientific tiles.
 */
export const STUDIO_MARKS: Record<'light' | 'dark', Record<StudioMarkHue, string>> = {
  light: {
    red: '#b03430',
    orange: '#ad4e18',
    yellow: '#8a6a12',
    green: '#21704d',
    cyan: '#176d7c',
    blue: '#2f5ea8',
    violet: '#6448a6',
    pink: '#9e3e6e',
  },
  dark: {
    red: '#f59792',
    orange: '#f2a56e',
    yellow: '#d9ba52',
    green: '#68c99b',
    cyan: '#5bc4d4',
    blue: '#96baf0',
    violet: '#c1abf0',
    pink: '#e89bc0',
  },
};

/** High-contrast text paired with `--tint-<hue>-bg` (7:1+ in both schemes). */
export const STUDIO_TINT_TEXT: Record<'light' | 'dark', Record<StudioMarkHue, string>> = {
  light: {
    red: '#5e1412',
    orange: '#592308',
    yellow: '#473405',
    green: '#0d3b26',
    cyan: '#0c3942',
    blue: '#152e59',
    violet: '#301d5e',
    pink: '#541937',
  },
  dark: {
    red: '#ffd6d4',
    orange: '#ffe0c7',
    yellow: '#f7ecc4',
    green: '#cff2e0',
    cyan: '#d4f3f8',
    blue: '#dce8fc',
    violet: '#e8dffc',
    pink: '#fad9ea',
  },
};

export type TrackPaletteHue =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'lime'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'violet'
  | 'pink'
  | 'brown'
  | 'slate';

export type TrackPaletteStep = 'deep' | 'studio' | 'soft';

export const TRACK_PALETTE_HUES: readonly TrackPaletteHue[] = [
  'red',
  'orange',
  'yellow',
  'lime',
  'green',
  'cyan',
  'blue',
  'violet',
  'pink',
  'brown',
  'slate',
];

export const TRACK_PALETTE_STEPS: readonly TrackPaletteStep[] = ['deep', 'studio', 'soft'];

/**
 * Radix-style 3-step matte track palette (11 hues including `brown` and `slate` neutrals × Deep /
 * Studio / Soft = 33 swatches + Neutral). `light.studio` aligns directly with `STUDIO_MARKS.light`
 * for the 8 core hues (`dark.studio` sits slightly deeper for solid filled tabs while `STUDIO_MARKS.dark`
 * is lifted for strokes/labels on `#434241`). Every swatch's `trackPaletteInk` holds APCA |Lc| >= 54.
 */
export const TRACK_PALETTE: Record<
  'light' | 'dark',
  Record<TrackPaletteStep, Record<TrackPaletteHue, string>>
> = {
  light: {
    deep: {
      red: '#8c2421',
      orange: '#8f3f12',
      yellow: '#6b510b',
      lime: '#496314',
      green: '#175438',
      cyan: '#10515c',
      blue: '#224682',
      violet: '#4b3382',
      pink: '#782b52',
      brown: '#5c3c28',
      slate: '#45474a',
    },
    studio: {
      red: '#b03430',
      orange: '#ad4e18',
      yellow: '#8a6a12',
      lime: '#56751b',
      green: '#21704d',
      cyan: '#176d7c',
      blue: '#2f5ea8',
      violet: '#6448a6',
      pink: '#9e3e6e',
      brown: '#754e34',
      slate: '#5c5e61',
    },
    soft: {
      red: '#d46662',
      orange: '#d97d45',
      yellow: '#b89432',
      lime: '#86a642',
      green: '#459972',
      cyan: '#3b96a6',
      blue: '#5c88cf',
      violet: '#9982d4',
      pink: '#c26995',
      brown: '#ab8468',
      slate: '#9a9b99',
    },
  },
  dark: {
    deep: {
      red: '#a84744',
      orange: '#9e4f1e',
      yellow: '#7d6319',
      lime: '#556e20',
      green: '#256e4c',
      cyan: '#227585',
      blue: '#3f639e',
      violet: '#735bb0',
      pink: '#9e4c74',
      brown: '#75533c',
      slate: '#5f6266',
    },
    studio: {
      red: '#e67c77',
      orange: '#e89358',
      yellow: '#c9a844',
      lime: '#98b84f',
      green: '#5ab88c',
      cyan: '#4cb6c7',
      blue: '#87ade8',
      violet: '#b299e6',
      pink: '#dc8ab2',
      brown: '#b58a6c',
      slate: '#8e9296',
    },
    soft: {
      red: '#f2aba7',
      orange: '#f2bc94',
      yellow: '#e0ca7e',
      lime: '#bed684',
      green: '#90d4b3',
      cyan: '#8ad4e0',
      blue: '#b3ccf2',
      violet: '#cfc0f0',
      pink: '#ebb5cf',
      brown: '#cfaea0',
      slate: '#bdbbb6',
    },
  },
};

/**
 * Picks the higher-contrast ink (`#ffffff` vs `#161514`) using WCAG 3 APCA perceptual contrast so
 * all 66 track swatches (33 light + 33 dark) hold |Lc| >= 54 on clip headers and Mixer footer tabs.
 */
export function trackPaletteInk(hex: string): string {
  const lightInk = '#ffffff';
  const darkInk = '#161514';
  const lightLc = Math.abs(apcaContrast(lightInk, hex));
  const darkLc = Math.abs(apcaContrast(darkInk, hex));
  return lightLc >= darkLc ? lightInk : darkInk;
}

/** Chosen shell neutral foundation, while retaining Mantine's stock role behavior. */
/*
 * One subtle warm-neutral family (Warm Alabaster light / Warm Graphite dark), lightest to darkest
 * in each ramp (3-5pt R-B spread, never manila-yellow or blue-obsidian):
 *   light  gray-0 page · 40% gray-0/white panel · white body/raised · gray-1 slot/header
 *          gray-2 well/inset · gray-3 seam/border · gray-4 control border · gray-5 subtle text
 *          gray-6 muted text · gray-7 neutral icons · black main text
 *   dark   dark-9 well (--seam mixes 55% black / dark-9) · dark-8 page · dark-7 panel · dark-6 slot
 *          dark-5 body/hover · dark-4 control border · dark-3 subtle text · dark-2 muted text
 *          dark-1 neutral icons · dark-0 main text
 */
export const defaultThemeTokens: ThemeTokens = {
  white: '#faf9f7',
  black: '#181716',
  // Warm Alabaster light ramp (subtle 3-5pt warmth matching Warm Graphite).
  gray: [
    '#ecebe8',
    '#e2e1dd',
    '#d4d2cd',
    '#b6b4ae',
    '#8a8882',
    '#686661',
    '#504e4a',
    '#3c3b38',
    '#292826',
    '#181716',
  ],
  // Bitwig Subtle Warm dark ramp (L=+19, R-B=+2: well #22 -> surface #31 -> panel #43 -> slot #52 -> body #5d).
  dark: [
    '#f6f5f4',
    '#dedddc',
    '#c5c4c3',
    '#b0b0ae',
    '#959493',
    '#5d5c5b',
    '#525150',
    '#434241',
    '#313130',
    '#222221',
  ],
  // Studio Petrol interactive UI accent: step 6 (#1f7080, Lc -83.4 / 5.69:1) for solid fills,
  // step 5 (#2c96a6) for crisp borders, focus rings, and tinted active chips (5.54:1 on --panel-slot).
  primary: [
    '#dff6fa',
    '#b6e6ee',
    '#89d1de',
    '#5db9ca',
    '#3da5b6',
    '#2c96a6',
    '#1f7080',
    '#195a67',
    '#13444e',
    '#0d2e35',
  ],
  // The same step in both schemes: white text holds 5.69:1 (APCA Lc -83.4) in both light and dark.
  primaryShade: { light: 6, dark: 6 },
  primaryRamp: {
    core: '#1f7080',
    contrast: 90,
    curve: 'even',
    endpointChroma: 100,
  },
  markerHues: defaultMarkerHues,
  markerRamp: defaultMarkerRamp,
};

function isPrimaryRamp(value: unknown): value is PrimaryRamp {
  return (
    typeof value === 'object' &&
    value !== null &&
    'core' in value &&
    typeof value.core === 'string' &&
    'contrast' in value &&
    typeof value.contrast === 'number' &&
    'curve' in value &&
    (value.curve === 'even' || value.curve === 'soft' || value.curve === 'dramatic') &&
    'endpointChroma' in value &&
    typeof value.endpointChroma === 'number'
  );
}

function isMarkerHues(value: unknown): value is MarkerHues {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.entries(defaultMarkerHues).every(
      ([name]) => name in value && typeof value[name as keyof typeof value] === 'number'
    )
  );
}

function isMarkerRamp(value: unknown): value is MarkerRamp {
  return (
    typeof value === 'object' &&
    value !== null &&
    'fraction' in value &&
    typeof value.fraction === 'number' &&
    'cap' in value &&
    typeof value.cap === 'number' &&
    (!('endBoost' in value) || typeof value.endBoost === 'number') &&
    'curve' in value &&
    (value.curve === 'even' || value.curve === 'soft' || value.curve === 'dramatic')
  );
}

export function isThemeTokens(value: unknown): value is StoredThemeTokens {
  const isColorShade = (shade: unknown): shade is ColorShade =>
    typeof shade === 'number' && Number.isInteger(shade) && shade >= 0 && shade <= 9;
  return (
    typeof value === 'object' &&
    value !== null &&
    'white' in value &&
    typeof value.white === 'string' &&
    'black' in value &&
    typeof value.black === 'string' &&
    'gray' in value &&
    Array.isArray(value.gray) &&
    value.gray.length === 10 &&
    value.gray.every((color) => typeof color === 'string') &&
    'dark' in value &&
    Array.isArray(value.dark) &&
    value.dark.length === 10 &&
    value.dark.every((color) => typeof color === 'string') &&
    'primary' in value &&
    Array.isArray(value.primary) &&
    value.primary.length === 10 &&
    value.primary.every((color) => typeof color === 'string') &&
    'primaryShade' in value &&
    typeof value.primaryShade === 'object' &&
    value.primaryShade !== null &&
    'light' in value.primaryShade &&
    isColorShade(value.primaryShade.light) &&
    'dark' in value.primaryShade &&
    isColorShade(value.primaryShade.dark) &&
    (!('primaryRamp' in value) || isPrimaryRamp(value.primaryRamp)) &&
    (!('markerHues' in value) || isMarkerHues(value.markerHues)) &&
    (!('markerRamp' in value) || isMarkerRamp(value.markerRamp))
  );
}

export function normalizeThemeTokens(tokens: StoredThemeTokens): ThemeTokens {
  return {
    ...tokens,
    primaryRamp: tokens.primaryRamp ?? {
      core: tokens.primary[6],
      contrast: 90,
      curve: 'even',
      endpointChroma: 100,
    },
    markerHues: tokens.markerHues ?? defaultMarkerHues,
    markerRamp: { ...defaultMarkerRamp, ...tokens.markerRamp },
  };
}

export function loadThemeTokens(): ThemeTokens {
  try {
    const saved = localStorage.getItem(themeTokensStorageKey);
    if (saved) {
      const parsed: unknown = JSON.parse(saved);
      if (isThemeTokens(parsed)) {
        return normalizeThemeTokens(parsed);
      }
    }
  } catch {
    // The source baseline remains available when storage is unavailable or malformed.
  }
  return defaultThemeTokens;
}
