import { describe, expect, it, vi } from 'vitest';
import { createCsoundVoice, type CsoundInstanceLike, type CsoundModuleLike } from './csoundHost';
import { CSOUND_PRESETS, DEFAULT_CSOUND_PRESET_ID, getCsoundPreset } from './csoundPresets';

describe('csoundPresets & csoundHost', () => {
  it('provides 4 curated microtonal .orc presets with instr 1 and k1..k4 channels', () => {
    expect(CSOUND_PRESETS).toHaveLength(4);
    expect(getCsoundPreset(undefined).id).toBe(DEFAULT_CSOUND_PRESET_ID);
    for (const preset of CSOUND_PRESETS) {
      expect(preset.orc).toContain('instr 1');
      expect(preset.orc).toContain('p4');
      expect(preset.orc).toContain('chnget "k1"');
      expect(preset.kLabels).toHaveLength(4);
    }
  });

  it('lazy-loads Csound in single-threaded non-SAB mode, queues score events, updates k-channels, and disposes cleanly', async () => {
    const scoreMsgs: string[] = [];
    const compiledOrcs: string[] = [];
    const channels = new Map<string, number>();
    const mockNode = { connect: vi.fn(), disconnect: vi.fn() };
    const stopSpy = vi.fn(async () => 0);
    const termSpy = vi.fn(async () => {});

    const mockCsound: CsoundInstanceLike = {
      setOption: vi.fn(async () => 0),
      compileOrc: vi.fn(async (orc: string) => {
        compiledOrcs.push(orc);
        return 0;
      }),
      setControlChannel: vi.fn(async (name: string, value: number) => {
        channels.set(name, value);
      }),
      inputMessage: vi.fn(async (msg: string) => {
        scoreMsgs.push(msg);
      }),
      start: vi.fn(async () => 0),
      stop: stopSpy,
      terminateInstance: termSpy,
      getNode: vi.fn(async () => mockNode as unknown as AudioNode),
    };

    const csoundFactory = vi.fn(async () => mockCsound);
    const loadCsound = vi.fn(async (): Promise<CsoundModuleLike> => ({ Csound: csoundFactory }));

    const voice = createCsoundVoice({
      context: { rawContext: { sampleRate: 44100, currentTime: 1.0 } },
      destination: { connect: vi.fn() },
      initialParams: {
        presetId: 'wgbow-string',
        k1: 0.5,
        k2: 0.3,
        k3: 0.2,
        k4: 0.6,
      },
      loadCsound,
    });

    // Queue a trigger and a held note before WASM finishes initializing
    voice.triggerAttackRelease(440, 0.5, 1.25, 0.85);
    voice.noteOn('k-1', 330, 0.75, 1.0);
    await voice.ready;

    expect(loadCsound).toHaveBeenCalledTimes(1);
    expect(csoundFactory).toHaveBeenCalledWith(
      expect.objectContaining({
        useWorker: false,
        useSAB: false,
        autoConnect: false,
      })
    );
    expect(compiledOrcs[0]).toContain('sr = 44100');
    expect(channels.get('k1')).toBe(0.5);
    expect(scoreMsgs[0]).toContain('i 1.101 0.2500 0.5000 440.0000 0.8500');
    expect(scoreMsgs[1]).toContain('i 1.01 0.0000 -1 330.0000 0.7500');

    voice.noteOff('k-1', 1.5);
    expect(scoreMsgs[2]).toContain('i -1.01 0.5000 0');

    // Stopping playback immediately releases active triggered notes (not only held noteOn notes).
    voice.releaseAll();
    expect(scoreMsgs[3]).toContain('i -1.101 0.2550 0');

    voice.updateParams({
      presetId: 'ji-fm-bell',
      k1: 0.9,
      k2: 0.4,
      k3: 0.3,
      k4: 0.2,
    });
    expect(channels.get('k1')).toBe(0.9);
    expect(compiledOrcs).toHaveLength(2);

    voice.dispose();
    expect(mockNode.disconnect).toHaveBeenCalledTimes(1);
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(termSpy).toHaveBeenCalledTimes(1);
  });
});
