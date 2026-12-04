import { DEFAULT_THEME, mergeMantineTheme } from '@mantine/core';
import { createAppTheme } from './foundation';
import { defaultThemeTokens } from './tokens';

/** Static theme used by Storybook and tests. The application can replace tokens locally. */
export const theme = mergeMantineTheme(DEFAULT_THEME, createAppTheme(defaultThemeTokens));
export { createAppTheme } from './foundation';
export {
  defaultThemeTokens,
  STUDIO_MARK_HUES,
  STUDIO_MARKS,
  STUDIO_TINT_TEXT,
  TRACK_PALETTE,
  TRACK_PALETTE_HUES,
  TRACK_PALETTE_STEPS,
  type StudioMarkHue,
  type TrackPaletteHue,
  type TrackPaletteStep,
} from './tokens';
export * from './radix';
export * from './radixRoles';
export * from './uiFonts';
