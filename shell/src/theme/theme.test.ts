import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, rem } from '@mantine/core';
import { defaultThemeTokens } from './tokens';
import { theme } from './index';

describe('theme boundaries', () => {
  it('keeps unowned foundation values on Mantine defaults and owns compact scale', () => {
    expect(theme.shadows).toEqual(DEFAULT_THEME.shadows);
    expect(theme.breakpoints).toEqual(DEFAULT_THEME.breakpoints);
    expect(theme.defaultRadius).toBe('xs');
    expect(theme.spacing).toEqual({
      xs: rem(4),
      sm: rem(6),
      md: rem(8),
      lg: rem(12),
      xl: rem(16),
    });
    expect(theme.radius).toEqual({
      xs: rem(2),
      sm: rem(3),
      md: rem(4),
      lg: rem(6),
      xl: rem(8),
    });
  });

  it('keeps the approved neutral foundation as the source baseline', () => {
    expect(defaultThemeTokens).toEqual({
      white: '#faf9f7',
      black: '#181716',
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
      primaryShade: { light: 6, dark: 6 },
      primaryRamp: {
        core: '#1f7080',
        contrast: 90,
        curve: 'even',
        endpointChroma: 100,
      },
      markerHues: {
        red: 25,
        orange: 52,
        yellow: 100,
        lime: 125,
        green: 150,
        teal: 178,
        cyan: 205,
        blue: 250,
        indigo: 275,
        violet: 300,
        grape: 325,
        pink: 350,
      },
      markerRamp: {
        fraction: 100,
        cap: 0.16,
        endBoost: 0,
        curve: 'even',
      },
    });
  });
});
