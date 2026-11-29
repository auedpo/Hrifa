import { describe, expect, it, vi } from 'vitest';
import { computeGesturePreview } from '../../../components/PianoRoll/pianoRollController';
import { DEFAULT_12EDO_ROWS } from '../../../components/PianoRoll/rollRows';
import { dbToLinearGain } from '../../../lib/audio/audioSchema';
import { PersistentAudioGraph } from '../audio/audioGraph';

describe('M1 ergonomics polish: absolute grid snap & Solo in Front', () => {
  it('snaps an off-grid polyrhythm note (e.g. 5:4 at 0.4q) onto standard 0.5q/2.0q gridlines on drag', () => {
    const note = {
      id: 'poly-note',
      start: 0.4, // 3rd 1/5th note in 5:4 poly
      duration: 0.2,
      pitchMidicents: 6000,
      label: 'C4',
      velocity: 0.8,
    };
    const pxPerQ = 100;
    const preview = computeGesturePreview(
      {
        kind: 'move',
        ids: ['poly-note'],
        anchorId: 'poly-note',
        x: 40,
        y: 100,
        moved: true,
        copy: false,
        bypassSnap: false,
      },
      { x: 205, y: 100 }, // rawDx = 1.65q -> targetStart = 2.05q -> snaps to 2.0q (1/2 note)!
      {
        notes: [note],
        pixelsPerQuarter: pxPerQ,
        pixelsPerSemitone: 16,
        axis: DEFAULT_12EDO_ROWS,
        customRows: false,
        snapUnit: 2, // 1/2 note
      }
    );
    expect(note.start + preview.dStart).toBeCloseTo(2.0, 6);
  });

  it('dims non-soloed channels by soloInFrontDimDb (-18 dB) while keeping muted channels at 0', () => {
    const gains = new Map<string, number>();
    let gainSeq = 0;
    class FakeGain {
      id = `g${++gainSeq}`;
      gain: { value: number; rampTo: (v: number) => void; setValueAtTime: (v: number) => void };
      constructor(initial = 1) {
        gains.set(this.id, initial);
        this.gain = {
          value: initial,
          rampTo: (v: number) => {
            this.gain.value = v;
            gains.set(this.id, v);
          },
          setValueAtTime: (v: number) => {
            this.gain.value = v;
            gains.set(this.id, v);
          },
        };
      }
      connect = vi.fn().mockReturnThis();
      toDestination = vi.fn().mockReturnThis();
      disconnect = vi.fn();
      dispose = vi.fn();
    }
    const fakeTone = { Gain: FakeGain, connect: vi.fn() } as never;
    const graph = new PersistentAudioGraph();
    graph.attach(fakeTone);

    graph.configureChannel('trk-a', { gain: 1, solo: true, muted: false });
    graph.configureChannel('trk-b', { gain: 1, solo: false, muted: false });
    graph.configureChannel('trk-c', { gain: 1, solo: false, muted: true });

    // Standard solo: trk-b is muted to 0
    const chMap = (graph as unknown as { channels: Map<string, { lastAppliedGain?: number }> })
      .channels;
    expect(chMap.get('trk-a')?.lastAppliedGain).toBeCloseTo(1, 4);
    expect(chMap.get('trk-b')?.lastAppliedGain).toBe(0);
    expect(chMap.get('trk-c')?.lastAppliedGain).toBe(0);

    // Solo in Front (-18 dB): trk-b is dimmed by -18 dB, trk-c stays 0 because it is explicitly muted
    graph.setSoloInFront(true, -18, 0);
    expect(chMap.get('trk-a')?.lastAppliedGain).toBeCloseTo(1, 4);
    expect(chMap.get('trk-b')?.lastAppliedGain).toBeCloseTo(dbToLinearGain(-18), 4);
    expect(chMap.get('trk-c')?.lastAppliedGain).toBe(0);
  });
});
