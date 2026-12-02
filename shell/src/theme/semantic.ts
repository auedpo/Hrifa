import type { CSSVariablesResolver } from '@mantine/core';
import { markerColorNames, markHex, markTint, type MarkScheme } from './markers';
import { RADIX_HUES, RADIX_STEPS_USED, radixHex, type RadixScheme } from './radix';
import { defaultThemeTokens, type ThemeTokens } from './tokens';

type Variables = Record<string, string>;

/**
 * `--cursor-scrub`: the pointer over a box that changes its number by dragging (the normal arrow with
 * a small up-down arrow beside it, as in Bitwig). 26px image, click point at the arrow tip (4, 2);
 * falls back to `ns-resize` if the image does not load. It stays visible while dragging: never `cursor: none`
 * (W-139: a page cannot warp the pointer back to the press point as Bitwig does, so a hidden pointer is lost).
 */
const CURSOR_SCRUB =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='26' height='26' viewBox='0 0 32 32'%3E%3Cpath d='M5 3v17l4.3-4 3 6.8 2.6-1.2-3-6.6H18z' fill='%23111' stroke='%23fff' stroke-width='1.3' stroke-linejoin='round'/%3E%3Cpath d='M24 5l-3.2 4h2.4v8h-2.4l3.2 4 3.2-4h-2.4V9h2.4z' fill='%23111' stroke='%23fff' stroke-width='1.1' stroke-linejoin='round'/%3E%3C/svg%3E\") 4 2, ns-resize";

/**
 * Per-scheme variables for every marker hue:
 *  - `--mark-<hue>`: the hue as a mark on a panel (lines, dots, text), at a lightness tuned for the
 *    scheme so it holds 3:1 or more there. Canvas and SVG code reads these, never a fixed shade.
 *  - `--tint-<hue>-bg` / `-bg-hover` / `-text`: a faint fill with hue-colored text at 7:1, for chips
 *    and badges. Mantine's "light" variant uses the same values.
 *
 * Mantine builds a color's `-light` variants by alpha-blending one of its shades, but only for hex or
 * rgb strings, and this palette is generated as oklch. Without these values every "light" badge and
 * button would fall back to solid black, so they are always supplied.
 */
function markerVariables(tokens: ThemeTokens, scheme: MarkScheme): Variables {
  // Tints sit on the same surfaces as a default button and its hover.
  const tintBase =
    scheme === 'light'
      ? { background: tokens.gray[1], hover: tokens.gray[2] }
      : { background: tokens.dark[6], hover: tokens.dark[5] };
  const variables: Variables = {};
  for (const name of markerColorNames) {
    const hue = tokens.markerHues[name];
    const tint = markTint(hue, scheme, tintBase);
    variables[`--mark-${name}`] = markHex(hue, scheme, name);
    variables[`--tint-${name}-bg`] = tint.background;
    variables[`--tint-${name}-bg-hover`] = tint.backgroundHover;
    variables[`--tint-${name}-text`] = tint.text;
    variables[`--mantine-color-${name}-light`] = tint.background;
    variables[`--mantine-color-${name}-light-hover`] = tint.backgroundHover;
    variables[`--mantine-color-${name}-light-color`] = tint.text;
  }
  // The primary color is the one interactive accent, drawn from the blue ramp. Buttons and badges
  // that take the primary color read `--mantine-color-primary-light`, so it is set alongside the
  // `--mantine-primary-color-*` names; left to Mantine it would blend the filled shade into black.
  for (const suffix of ['light', 'light-hover', 'light-color']) {
    variables[`--mantine-primary-color-${suffix}`] = variables[`--mantine-color-blue-${suffix}`];
    variables[`--mantine-color-primary-${suffix}`] = variables[`--mantine-color-blue-${suffix}`];
  }
  return variables;
}

function mixHex(fgHex: string, bgHex: string, weight: number): string {
  const parse = (hex: string, offset: number) => Number.parseInt(hex.slice(offset, offset + 2), 16);
  const channel = (offset: number) =>
    Math.round(parse(fgHex, offset) * weight + parse(bgHex, offset) * (1 - weight))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/**
 * `--rx-<hue>-<step>`: the Radix Colors step for the scheme (see radix.ts), for the colored tiles of the Modes and
 * Pairs panels. Also drives `--mark-<hue>` (step 11: high-contrast mark/line/dot) and `--tint-<hue>-*` (steps 3/4/12)
 * for the eight core Radix hues so all marks, lines, polygons, chips, and tiles share one Radix standard.
 */
function radixVariables(scheme: RadixScheme, baseHex: string): Variables {
  const variables: Variables = {};
  for (const hue of RADIX_HUES) {
    for (const step of RADIX_STEPS_USED) {
      variables[`--rx-${hue}-${step}`] = radixHex(scheme, hue, step);
    }
    const bg =
      scheme === 'dark'
        ? mixHex(radixHex('dark', hue, 8), baseHex, 0.3)
        : mixHex(radixHex('light', hue, 6), baseHex, 0.28);
    const bgHover =
      scheme === 'dark'
        ? mixHex(radixHex('dark', hue, 8), baseHex, 0.42)
        : mixHex(radixHex('light', hue, 6), baseHex, 0.4);
    const text = radixHex(scheme, hue, 12);
    variables[`--mark-${hue}`] = radixHex(scheme, hue, 11);
    variables[`--tint-${hue}-bg`] = bg;
    variables[`--tint-${hue}-bg-hover`] = bgHover;
    variables[`--tint-${hue}-text`] = text;
    variables[`--mantine-color-${hue}-light`] = bg;
    variables[`--mantine-color-${hue}-light-hover`] = bgHover;
    variables[`--mantine-color-${hue}-light-color`] = text;
  }
  // Primary light variants track Radix blue.
  for (const suffix of ['light', 'light-hover', 'light-color']) {
    variables[`--mantine-primary-color-${suffix}`] = variables[`--mantine-color-blue-${suffix}`];
    variables[`--mantine-color-primary-${suffix}`] = variables[`--mantine-color-blue-${suffix}`];
  }
  return variables;
}

/**
 * Application roles. Apps use these names, never palette positions. Mantine's stock mapping of
 * neutral steps to roles is kept, except in three places the roles need more than it offers:
 *  - the page is its own tier (`--surface`), so a panel is visibly distinct from it;
 *  - generic borders and dividers (`default-border`) are subtler than control outlines, which keep the
 *    ramp's control step (gray-4 / dark-4) so inputs hold 3:1 against the panel;
 *  - hover steps one tier past the panel in light mode.
 * It also adds the studio tiers a dense editor needs beyond page/panel/inset (see THEMING.md):
 * `--panel-well` (deepest recess), `--panel-slot` (empty cells, fields), `--panel-body` (the work
 * area: canvas, lanes), `--panel-header` (device and panel headers), `--grid` (lines and cell edges)
 * and `--chrome` (title bars, raised controls). In dark mode they climb from the ramp; the in-between
 * ones are mixes of two ramp steps so they track the tokens.
 */
export function createSemanticResolver(tokens: ThemeTokens): CSSVariablesResolver {
  return () => ({
    variables: {
      '--accent': 'var(--mantine-primary-color-filled)',
      '--accent-tint': 'var(--mantine-primary-color-light)',
      '--accent-tint-text': 'var(--mantine-primary-color-light-color)',
      '--focus-ring': 'var(--mantine-primary-color-filled)',
      '--radius-panel': 'var(--mantine-radius-default)',
      '--radius-control': 'var(--mantine-radius-sm)',
      '--radius-hairline': '2px',
      '--cursor-scrub': CURSOR_SCRUB,
      '--shadow-panel': 'var(--mantine-shadow-xs)',
      '--panel': 'var(--mantine-color-body)',
      '--border': 'var(--mantine-color-default-border)',
      '--text': 'var(--mantine-color-text)',
      '--text-muted': 'var(--mantine-color-dimmed)',
      '--text-subtle': 'var(--mantine-color-placeholder)',
      '--input-height-xs': '1.25rem',
      '--input-height-sm': '1.375rem',
      '--button-height-xs': '1.25rem',
      '--button-height-sm': '1.375rem',
      '--button-height-compact-xs': '1.25rem',
      '--ai-size-sm': '1.375rem',
      '--ui-row-height': 'var(--input-height-sm)',
      '--ui-strip-height': '1.625rem',
      '--input-bg': 'var(--surface)',
      '--input-bd': 'var(--grid)',
      '--input-bd-focus': 'var(--focus-ring)',
    },
    light: {
      '--surface': 'var(--mantine-color-gray-0)',
      '--panel': 'color-mix(in srgb, var(--mantine-color-gray-0) 40%, var(--mantine-color-white))',
      '--panel-raised': 'var(--mantine-color-white)',
      '--panel-inset': 'var(--mantine-color-gray-2)',
      '--panel-well': 'var(--mantine-color-gray-2)',
      '--panel-slot': 'var(--mantine-color-gray-1)',
      '--panel-body': 'var(--mantine-color-white)',
      '--panel-header': 'var(--mantine-color-gray-1)',
      '--grid': 'color-mix(in srgb, var(--mantine-color-gray-3) 45%, var(--mantine-color-gray-2))',
      '--chrome': 'var(--mantine-color-white)',
      '--row-alt': 'color-mix(in srgb, var(--mantine-color-black) 3.5%, transparent)',
      '--piano-key-white': 'var(--mantine-color-white)',
      '--piano-key-white-border': 'var(--mantine-color-gray-2)',
      '--piano-key-white-text': 'var(--mantine-color-gray-7)',
      '--piano-key-black': 'var(--mantine-color-dark-7)',
      '--piano-key-black-border': 'var(--mantine-color-dark-9)',
      '--piano-key-black-text': 'var(--mantine-color-gray-2)',
      '--piano-key-c-border': 'var(--mantine-color-gray-4)',
      '--roll-bg': 'var(--mantine-color-gray-0)',
      '--roll-band-alt': 'color-mix(in srgb, var(--mantine-color-gray-2) 55%, transparent)',
      '--roll-grid-sub': 'color-mix(in srgb, var(--mantine-color-gray-3) 36%, transparent)',
      '--roll-grid-beat': 'color-mix(in srgb, var(--mantine-color-gray-4) 36%, transparent)',
      '--roll-grid-bar': 'color-mix(in srgb, var(--mantine-color-gray-6) 44%, transparent)',
      '--roll-grid-row': 'color-mix(in srgb, var(--mantine-color-gray-3) 42%, transparent)',
      '--roll-grid-octave': 'color-mix(in srgb, var(--mantine-color-gray-5) 45%, transparent)',
      '--roll-note-tone': '88%',
      '--roll-note-neutral':
        'color-mix(in srgb, var(--mantine-color-gray-5) 55%, var(--mantine-color-gray-3))',
      '--roll-note-edge': 'var(--mantine-color-black)',
      '--roll-note-colored-text': 'var(--mantine-color-white)',
      '--control-border': 'var(--mantine-color-gray-4)',
      '--text-danger': 'color-mix(in srgb, var(--mark-red) 85%, var(--text))',
      '--mantine-color-error': 'var(--text-danger)',
      '--mantine-color-default-border': 'var(--mantine-color-gray-2)',
      '--mantine-color-default-hover': 'var(--mantine-color-gray-1)',
      ...markerVariables(tokens, 'light'),
      ...radixVariables('light', tokens.white),
      // Match the ScrubNumber fill bar (26% --accent) so Light buttons/badges are calm and consistent.
      '--mantine-primary-color-light':
        'color-mix(in srgb, var(--mantine-primary-color-filled) 26%, transparent)',
      '--mantine-primary-color-light-hover':
        'color-mix(in srgb, var(--mantine-primary-color-filled) 36%, transparent)',
      '--mantine-primary-color-light-color': tokens.primary[9],
      '--mantine-color-primary-light': 'var(--mantine-primary-color-light)',
      '--mantine-color-primary-light-hover': 'var(--mantine-primary-color-light-hover)',
      '--mantine-color-primary-light-color': 'var(--mantine-primary-color-light-color)',
    },
    dark: {
      '--surface': 'var(--mantine-color-dark-8)',
      '--panel-raised': 'var(--mantine-color-dark-6)',
      '--panel-inset': 'var(--mantine-color-dark-9)',
      '--panel-well': 'var(--mantine-color-dark-9)',
      '--panel-slot': 'var(--mantine-color-dark-6)',
      '--panel-body': 'var(--mantine-color-dark-5)',
      '--panel-header':
        'color-mix(in srgb, var(--mantine-color-dark-4) 10%, var(--mantine-color-dark-5))',
      '--grid': 'color-mix(in srgb, var(--mantine-color-dark-4) 24%, var(--mantine-color-dark-5))',
      '--chrome':
        'color-mix(in srgb, var(--mantine-color-dark-4) 32%, var(--mantine-color-dark-5))',
      '--row-alt': 'color-mix(in srgb, var(--mantine-color-black) 10%, transparent)',
      '--piano-key-white':
        'color-mix(in srgb, var(--mantine-color-dark-3) 50%, var(--mantine-color-dark-5))',
      '--piano-key-white-border': 'var(--mantine-color-dark-5)',
      '--piano-key-white-text': 'var(--mantine-color-dark-9)',
      '--piano-key-black': 'var(--mantine-color-dark-9)',
      '--piano-key-black-border': 'var(--mantine-color-black)',
      '--piano-key-black-text': 'var(--mantine-color-dark-2)',
      '--piano-key-c-border': 'var(--mantine-color-dark-7)',
      '--roll-bg':
        'color-mix(in srgb, var(--mantine-color-dark-6) 72%, var(--mantine-color-dark-5))',
      '--roll-band-alt': 'color-mix(in srgb, var(--mantine-color-dark-8) 46%, transparent)',
      '--roll-grid-sub': 'color-mix(in srgb, var(--mantine-color-dark-4) 24%, transparent)',
      '--roll-grid-beat': 'color-mix(in srgb, var(--mantine-color-dark-3) 26%, transparent)',
      '--roll-grid-bar': 'color-mix(in srgb, var(--mantine-color-dark-2) 40%, transparent)',
      '--roll-grid-row': 'color-mix(in srgb, var(--mantine-color-dark-9) 45%, transparent)',
      '--roll-grid-octave': 'color-mix(in srgb, var(--mantine-color-dark-9) 85%, transparent)',
      '--roll-note-tone': '84%',
      '--roll-note-neutral':
        'color-mix(in srgb, var(--mantine-color-dark-4) 18%, var(--panel-body))',
      '--roll-note-edge': 'var(--mantine-color-white)',
      '--roll-note-colored-text': 'var(--mantine-color-black)',
      '--control-border': 'var(--mantine-color-dark-4)',
      '--text-danger': 'var(--tint-red-text)',
      '--mantine-color-error': 'var(--text-danger)',
      '--mantine-color-default-border': 'var(--mantine-color-dark-5)',
      ...markerVariables(tokens, 'dark'),
      ...radixVariables('dark', tokens.dark[7]),
      // Override Radix dark blue step 3 (#0d2847), which is darker than our warm-gray panels;
      // mix primary-5 over --panel-slot so light buttons/badges stay noticeably blue without going dark.
      '--mantine-primary-color-light': `color-mix(in srgb, ${tokens.primary[5]} 38%, var(--panel-slot))`,
      '--mantine-primary-color-light-hover': `color-mix(in srgb, ${tokens.primary[5]} 50%, var(--panel-slot))`,
      '--mantine-primary-color-light-color': tokens.primary[0],
      '--mantine-color-primary-light': 'var(--mantine-primary-color-light)',
      '--mantine-color-primary-light-hover': 'var(--mantine-primary-color-light-hover)',
      '--mantine-color-primary-light-color': 'var(--mantine-primary-color-light-color)',
    },
  });
}

/** The resolver for the baseline tokens, used by Storybook and tests. */
export const semanticVariablesResolver = createSemanticResolver(defaultThemeTokens);
