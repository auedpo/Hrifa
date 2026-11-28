import { afterEach, describe, expect, it, vi } from 'vitest';
import { edoPitch, monzoPitch } from '../../../lib/pitch-output/pitch';
import { DEFAULT_AUDITION_MS, LiveAuditionController } from './liveAudition';
import { PREVIEW_BUS_ID } from './types';

describe('LiveAuditionController', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('auditions chords on persistent channels and releases cleanly after the gate', () => {
    vi.useFakeTimers();
    const noteOn = vi.fn().mockResolvedValue(undefined);
    const noteOff = vi.fn();
    const controller = new LiveAuditionController({ noteOn, noteOff });

    const handled = controller.auditionNotes(
      PREVIEW_BUS_ID,
      'chords',
      [monzoPitch({}), monzoPitch({ 2: -2, 5: 1 }), monzoPitch({ 2: -1, 3: 1 })],
      { velocity: 0.75 }
    );

    expect(handled).toBe(true);
    expect(noteOn).toHaveBeenCalledTimes(3);
    expect(noteOn).toHaveBeenNthCalledWith(
      1,
      PREVIEW_BUS_ID,
      'chords:0',
      monzoPitch({}),
      0.75,
      undefined
    );

    // Replacing the audition releases the prior voices first without waiting for the timer
    controller.auditionNotes(PREVIEW_BUS_ID, 'chords', [edoPitch(12, 0)]);
    expect(noteOff).toHaveBeenCalledTimes(3);
    expect(noteOn).toHaveBeenCalledTimes(4);

    vi.advanceTimersByTime(DEFAULT_AUDITION_MS);
    expect(noteOff).toHaveBeenCalledTimes(4);
    expect(noteOff).toHaveBeenLastCalledWith(PREVIEW_BUS_ID, 'chords:0');
  });

  it('supports held note + glide + dispose cleanup and returns false for legacy engine mocks', () => {
    const legacy = new LiveAuditionController({});
    expect(legacy.auditionNotes(PREVIEW_BUS_ID, 'note', [edoPitch(12, 0)])).toBe(false);

    const noteOn = vi.fn().mockResolvedValue(undefined);
    const noteOff = vi.fn();
    const glideVoice = vi.fn();
    const controller = new LiveAuditionController({ noteOn, noteOff, glideVoice });

    controller.holdNote(PREVIEW_BUS_ID, 'drag', edoPitch(12, 0));
    controller.glideNote(PREVIEW_BUS_ID, 'drag', edoPitch(12, 7), 30);
    expect(glideVoice).toHaveBeenCalledWith(PREVIEW_BUS_ID, 'drag:0', edoPitch(12, 7), 30);

    controller.dispose();
    expect(noteOff).toHaveBeenCalledWith(PREVIEW_BUS_ID, 'drag:0');
  });
});
