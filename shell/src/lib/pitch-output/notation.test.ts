import { describe, expect, it } from 'vitest';
import {
  formatNotationPitch,
  formatNotationPitchClass,
  isNotationId,
  isNotationRoot,
} from './notation';
import { centsPitch, edoPitch, monzoPitch } from './pitch';

describe('notation pipeline & Spartan / 13-limit Sagittal', () => {
  it('validates notation ids and roots, and defers default mode to callers', () => {
    expect(isNotationId('default')).toBe(true);
    expect(isNotationId('sagittal-spartan')).toBe(true);
    expect(isNotationId('sagittal-13lim')).toBe(true);
    expect(isNotationId('unknown')).toBe(false);

    expect(isNotationRoot('C')).toBe(true);
    expect(isNotationRoot('A')).toBe(true);
    expect(isNotationRoot('H')).toBe(false);

    expect(formatNotationPitch(monzoPitch({ 3: 1, 2: -1 }), 'default')).toBeNull();
    expect(formatNotationPitchClass(1, 31, 'default')).toBeNull();
  });

  it('formats JI monzos in Spartan Sagittal', () => {
    expect(formatNotationPitch(monzoPitch({}), 'sagittal-spartan')).toBe('C4');
    expect(formatNotationPitch(monzoPitch({ 2: 1 }), 'sagittal-spartan')).toBe('C5');
    expect(formatNotationPitch(monzoPitch({ 2: -1 }), 'sagittal-spartan')).toBe('C3');
    // 5/4 (~386.31c) -> E (407.82c) - 21.51c (5C down = \uE303)
    expect(formatNotationPitch(monzoPitch({ 5: 1, 2: -2 }), 'sagittal-spartan')).toBe('E\uE3034');
    // 6/5 (~315.64c) -> E (407.82c) - 92.18c (b5C-up = \uE315)
    expect(formatNotationPitch(monzoPitch({ 2: 1, 3: 1, 5: -1 }), 'sagittal-spartan')).toBe(
      'E\uE3154'
    );
    // 11/8 (~551.32c) -> F (498.04c) + 53.27c (11M up = \uE30A)
    expect(formatNotationPitch(monzoPitch({ 11: 1, 2: -3 }), 'sagittal-spartan')).toBe('F\uE30A4');
  });

  it('formats 13-limit JI monzos with exact prime-factorized spelling', () => {
    expect(formatNotationPitch(monzoPitch({}), 'sagittal-13lim', 'C')).toBe('C4');
    expect(formatNotationPitch(monzoPitch({ 3: 1, 2: -1 }), 'sagittal-13lim', 'C')).toBe('G4');
    expect(formatNotationPitch(monzoPitch({ 5: 1, 2: -2 }), 'sagittal-13lim', 'C')).toBe(
      'E\uE3034'
    );
    expect(formatNotationPitch(monzoPitch({ 2: 1, 3: 1, 5: -1 }), 'sagittal-13lim', 'C')).toBe(
      'E\uE3154'
    );
    expect(formatNotationPitch(monzoPitch({ 7: 1, 2: -2 }), 'sagittal-13lim', 'C')).toBe(
      'B\uE3214'
    );
    expect(formatNotationPitch(monzoPitch({ 11: 1, 2: -3 }), 'sagittal-13lim', 'C')).toBe(
      'F\uE30A4'
    );
    expect(formatNotationPitch(monzoPitch({ 13: 1, 2: -3 }), 'sagittal-13lim', 'C')).toBe(
      'A\uE30F4'
    );
    expect(formatNotationPitch(monzoPitch({ 3: 1, 5: 1, 2: -3 }), 'sagittal-13lim', 'C')).toBe(
      'B\uE3034'
    );
    expect(formatNotationPitch(monzoPitch({ 7: 1, 5: -1 }), 'sagittal-13lim', 'C')).toBe(
      'G\uE31D4'
    );
  });

  it('supports display-time reference roots (A, D, etc.) across JI and 12-EDO', () => {
    // 1/1 = A4
    expect(formatNotationPitch(monzoPitch({}), 'sagittal-13lim', 'A')).toBe('A4');
    expect(formatNotationPitch(monzoPitch({ 3: 1, 2: -1 }), 'sagittal-13lim', 'A')).toBe('E5');
    expect(formatNotationPitch(monzoPitch({ 2: 2, 3: -1 }), 'sagittal-13lim', 'A')).toBe('D5');
    expect(formatNotationPitch(monzoPitch({ 5: 1, 2: -2 }), 'sagittal-13lim', 'A')).toBe(
      'C\uE3145'
    );
    expect(formatNotationPitch(monzoPitch({ 7: 1, 2: -2 }), 'sagittal-13lim', 'A')).toBe(
      'G\uE3055'
    );

    // 1/1 = D4
    expect(formatNotationPitch(monzoPitch({}), 'sagittal-13lim', 'D')).toBe('D4');
    expect(formatNotationPitch(monzoPitch({ 3: 1, 2: -1 }), 'sagittal-13lim', 'D')).toBe('A4');
    expect(formatNotationPitch(monzoPitch({ 5: 1, 2: -2 }), 'sagittal-13lim', 'D')).toBe(
      'F\uE3144'
    );
    expect(formatNotationPitch(monzoPitch({ 7: 1, 2: -2 }), 'sagittal-13lim', 'D')).toBe(
      'C\uE3055'
    );

    // 12-EDO with root D
    expect(formatNotationPitch(edoPitch(12, 0), 'sagittal-13lim', 'D')).toBe('D4');
    expect(formatNotationPitch(edoPitch(12, 2), 'sagittal-13lim', 'D')).toBe('E4');
  });

  it('formats 12-EDO cleanly and distinguishes non-12 EDO steps', () => {
    expect(formatNotationPitch(edoPitch(12, 0), 'sagittal-spartan')).toBe('C4');
    expect(formatNotationPitch(edoPitch(12, 1), 'sagittal-spartan')).toBe('C\uE3184');
    expect(formatNotationPitch(edoPitch(12, 3), 'sagittal-spartan')).toBe('E\uE3194');
    expect(formatNotationPitchClass(1, 12, 'sagittal-spartan')).toBe('C\uE318');

    const edo31 = [0, 1, 2, 3, 4, 5].map((step) =>
      formatNotationPitch(edoPitch(31, step), 'sagittal-spartan')
    );
    expect(new Set(edo31).size).toBe(6);
    expect(edo31[0]).toBe('C4');

    // 22-EDO step 7 (~381.82c) -> E (407.82c) - 26.00c (7C down = \uE305)
    expect(formatNotationPitch(edoPitch(22, 7), 'sagittal-spartan')).toBe('E\uE3054');
    // 53-EDO step 1 (~22.64c) -> C + 22.64c (5C up = \uE302)
    expect(formatNotationPitch(edoPitch(53, 1), 'sagittal-spartan')).toBe('C\uE3024');
  });

  it('wraps octaves cleanly across the B/C boundary', () => {
    // -20c from C4 should spell as C4 lowered by 5C (\uE303), not B3 raised
    expect(formatNotationPitch(centsPitch(-20), 'sagittal-spartan')).toBe('C\uE3034');
  });
});
