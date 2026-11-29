import { describe, expect, it, vi } from 'vitest';
import {
  createSoundfontWorkletVoice,
  hzToSoundfontMidiBend,
  type SoundfontWorkletVoice,
} from './soundfontWorkletVoice';
import type { WorkletNodeLike } from './workletHost';

function createFakeWorkletEnv() {
  const posted: Array<{ message: unknown; transfer?: Transferable[] }> = [];
  const fakeNode: WorkletNodeLike = {
    port: {
      postMessage: vi.fn((message: unknown, transfer?: Transferable[]) => {
        posted.push({ message, transfer });
      }),
      onmessage: null,
    },
    onprocessorerror: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const addModule = vi.fn().mockResolvedValue(undefined);
  const ctx = { sampleRate: 48000 } as unknown as BaseAudioContext;
  return { ctx, fakeNode, posted, addModule };
}

describe('soundfontWorkletVoice', () => {
  it('converts exact Float64 Hz to MIDI note + microtonal 14-bit pitch bend', () => {
    const a4 = hzToSoundfontMidiBend(440);
    expect(a4.note).toBe(69);
    expect(a4.bendCents).toBeCloseTo(0, 6);
    expect(a4.bendWheel).toBe(8192);

    // 7/4 harmonic seventh above C4 (261.6255653 * 7/4 = 457.8447 Hz -> ~968.826c -> Bb4 -31.17c)
    const septimal = hzToSoundfontMidiBend(261.6255653005986 * (7 / 4));
    expect(septimal.note).toBe(70);
    expect(septimal.bendCents).toBeCloseTo(-31.174, 2);
    expect(septimal.bendWheel).toBeLessThan(8192);
  });

  it('transfers raw SF2 buffer once per fileId and forwards noteOn/glide/noteOff/cancelFuture', async () => {
    const { ctx, fakeNode, posted, addModule } = createFakeWorkletEnv();
    const onError = vi.fn();
    const voice = (await createSoundfontWorkletVoice({
      context: ctx,
      destination: { input: {} },
      workletUrl: '/Hrifa/assets/sf2.worklet.js',
      onError,
      hostDeps: {
        addModule,
        createNode: () => fakeNode,
      },
    })) as SoundfontWorkletVoice;

    expect(voice).not.toBeNull();
    expect(addModule).toHaveBeenCalledWith(ctx, '/Hrifa/assets/sf2.worklet.js');

    const patch = { bankMSB: 0, bankLSB: 0, program: 0, isDrum: false };
    const buf = new ArrayBuffer(16);
    voice.noteOn('k1', 'piano.sf2#16', patch, 440, 0.8, 1.25, buf);
    voice.noteOn('k2', 'piano.sf2#16', patch, 550, 0.7, 1.5, new ArrayBuffer(16));
    voice.glide('k1', 457.8447);
    voice.noteOff('k1', 2.0);
    voice.cancelFuture(1.4);
    voice.releaseAll();

    // Bank transferred only once despite two noteOn calls for same fileId.
    const loadMsgs = posted.filter((p) => (p.message as { type: string }).type === 'load-bank');
    expect(loadMsgs).toHaveLength(1);
    expect(loadMsgs[0].transfer).toHaveLength(1);

    const types = posted.map((p) => (p.message as { type: string }).type);
    expect(types).toEqual([
      'load-bank',
      'note-on',
      'note-on',
      'glide',
      'note-off',
      'cancel-future',
      'release-all',
    ]);

    // Processor port error routes to onError telemetry callback.
    fakeNode.port.onmessage?.({
      data: { type: 'error', message: 'corrupt sf2' },
    } as MessageEvent);
    expect(onError).toHaveBeenCalledWith('SoundFont worklet error', 'corrupt sf2');

    voice.dispose();
    expect(fakeNode.disconnect).toHaveBeenCalledTimes(1);
  });
});
