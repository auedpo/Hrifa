import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resetWorkletRegistrations,
  soundfontVoiceId,
  unloadSoundfont,
  type WorkletNodeLike,
} from '../../../lib/audio';
import * as sfLib from '../../../lib/audio/soundfontLibrary';
import { edoPitch } from '../../../lib/pitch-output/pitch';
import { audioTelemetryStore, resetAudioTelemetry } from './audioTelemetryStore';
import { ToneAudioEngine } from './ToneAudioEngine';

function createFakeTone(rawCtx: BaseAudioContext) {
  class FakeGain {
    gain = {
      value: 1,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    };
    connect = vi.fn().mockReturnThis();
    toDestination = vi.fn().mockReturnThis();
    disconnect = vi.fn();
    dispose = vi.fn();
  }
  return {
    Gain: FakeGain,
    start: vi.fn().mockResolvedValue(undefined),
    now: () => 1.0,
    getContext: () => ({ rawContext: rawCtx, currentTime: 1.0 }),
    connect: vi.fn(),
  };
}

describe('M1: Live AudioWorklet SoundFont playback in ToneAudioEngine', () => {
  const fileId = 'test-piano.sf2#64';
  const voiceId = soundfontVoiceId(fileId, {
    bank: 0,
    bankLSB: 0,
    program: 0,
    isDrum: false,
    name: 'Test Piano',
  });

  afterEach(() => {
    vi.restoreAllMocks();
    unloadSoundfont(fileId);
    resetAudioTelemetry();
  });

  it('supports live noteOn, glideVoice, noteOff, and triggerAt on sf2: voices via AudioWorklet', async () => {
    const rawCtx = { sampleRate: 48000, currentTime: 1.0 } as unknown as BaseAudioContext;
    const posted: Array<{ type: string; [k: string]: unknown }> = [];
    const fakeNode: WorkletNodeLike = {
      port: {
        postMessage: vi.fn((msg: { type: string }) => {
          posted.push(msg);
        }),
        onmessage: null,
      },
      onprocessorerror: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    };

    vi.spyOn(sfLib, 'soundfontVoice').mockImplementation((id) =>
      id === voiceId
        ? {
            fileId,
            bank: {} as never,
            name: 'Test Piano',
            patch: { bankMSB: 0, bankLSB: 0, program: 0, isDrum: false },
          }
        : undefined
    );
    vi.spyOn(sfLib, 'soundfontRawBuffer').mockImplementation((id) =>
      id === fileId ? new ArrayBuffer(64) : undefined
    );

    const engine = new ToneAudioEngine(
      async () => createFakeTone(rawCtx) as never,
      async () => ({}) as never,
      async () => ({}) as never,
      {
        addModule: vi.fn().mockResolvedValue(undefined),
        createNode: () => fakeNode,
      }
    );

    await engine.ensureReady();
    engine.configureChannel('trk-sf2', {
      instrumentId: voiceId,
      synthPatch: { kind: 'preset', instrumentId: voiceId },
    });

    // Live noteOn -> glideVoice -> noteOff (previously threw in Arc 1).
    await engine.noteOn('trk-sf2', 'v1', edoPitch(31, 10), 0.85);
    engine.glideVoice('trk-sf2', 'v1', edoPitch(31, 18), 120);
    engine.noteOff('trk-sf2', 'v1');

    // Scheduled lookahead triggerAt (RollingScheduler path).
    engine.triggerAt(
      'trk-sf2',
      { noteId: 'n1', pitch: edoPitch(31, 25), durationSeconds: 0.5, velocity: 0.8 },
      1.01
    );

    // Wait a tick for immediate ScheduledVoiceQueue dispatch.
    const types = posted.map((m) => m.type);
    expect(types).toContain('load-bank');
    expect(types).toContain('note-on');
    expect(types).toContain('glide');
    expect(types).toContain('note-off');

    // Processor error surfaces in audioTelemetryStore.
    fakeNode.onprocessorerror?.({ message: 'worklet fault' } as unknown as Event);
    expect(audioTelemetryStore.get().events.some((e) => e.kind === 'playback-error')).toBe(true);

    engine.releaseAllChannels();
    expect(posted.some((m) => m.type === 'release-all')).toBe(true);

    engine.dispose();
    resetWorkletRegistrations(rawCtx);
  });
});
