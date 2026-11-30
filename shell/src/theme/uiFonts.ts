export type UiFontId =
  | 'pt-root-ui'
  | 'golos-ui'
  | 'figtree-hinted'
  | 'barlow'
  | 'lato'
  | 'ibm-plex-sans';

export interface UiFontOption {
  id: UiFontId;
  label: string;
  description: string;
  family: string;
  headingsFamily: string;
}

export const DEFAULT_UI_FONT: UiFontId = 'ibm-plex-sans';

export const UI_FONT_OPTIONS: readonly UiFontOption[] = [
  {
    id: 'ibm-plex-sans',
    label: 'IBM Plex Sans',
    description: 'IBM hand-hinted technical neo-grotesk sans (default).',
    family: '"IBM Plex Sans", BravuraText, sans-serif',
    headingsFamily: '"IBM Plex Sans", sans-serif',
  },
  {
    id: 'pt-root-ui',
    label: 'PT Root UI',
    description: 'ParaType hand-hinted UI sans with native tabular numbers.',
    family: '"PT Root UI", BravuraText, sans-serif',
    headingsFamily: '"PT Root UI", sans-serif',
  },
  {
    id: 'golos-ui',
    label: 'Golos UI',
    description: 'ParaType hand-hinted geometric/neo-grotesk UI sans.',
    family: '"Golos UI", BravuraText, sans-serif',
    headingsFamily: '"Golos UI", sans-serif',
  },
  {
    id: 'figtree-hinted',
    label: 'Figtree (hinted)',
    description: 'Static Figtree processed with ttfautohint for DirectWrite grid-fitting.',
    family: '"Figtree Hinted", BravuraText, sans-serif',
    headingsFamily: '"Figtree Hinted", sans-serif',
  },
  {
    id: 'barlow',
    label: 'Barlow',
    description: 'Compact geometric/grotesk sans with TrueType hinting.',
    family: 'Barlow, BravuraText, sans-serif',
    headingsFamily: 'Barlow, sans-serif',
  },
  {
    id: 'lato',
    label: 'Lato',
    description: 'Semi-geometric warm humanist sans with TrueType hinting.',
    family: 'Lato, BravuraText, sans-serif',
    headingsFamily: 'Lato, sans-serif',
  },
] as const;

export function isUiFontId(value: unknown): value is UiFontId {
  return typeof value === 'string' && UI_FONT_OPTIONS.some((entry) => entry.id === value);
}

export function getUiFontOption(id: UiFontId): UiFontOption {
  return UI_FONT_OPTIONS.find((entry) => entry.id === id) ?? UI_FONT_OPTIONS[0];
}

/**
 * Switches the live UI typeface across the entire app immediately by updating Mantine's root
 * `--mantine-font-family` and `--mantine-font-family-headings` custom properties.
 */
export function applyUiFont(id: UiFontId): void {
  if (typeof document === 'undefined') {
    return;
  }
  const option = getUiFontOption(id);
  document.documentElement.style.setProperty('--mantine-font-family', option.family);
  document.documentElement.style.setProperty(
    '--mantine-font-family-headings',
    option.headingsFamily
  );
}
