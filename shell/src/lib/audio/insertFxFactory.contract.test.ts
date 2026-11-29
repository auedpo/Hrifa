import { describe, expect, it, vi } from 'vitest';
import { createInsertFxSlot } from './audioSchema';
import { createInsertFxSync } from './insertFxFactory';
import { INSERT_FX_REGISTRY, INSERT_FX_TYPES } from './insertFxRegistry';

/**
 * Spec-strict mock mirroring real `tone@15.1.22` + Web Audio API invariants:
 * - `Compressor.threshold` has `units: 'decibels', convert: false` and throws `RangeError` if
 *   `rampTo(v)` dispatches `exponentialRampToValueAtTime(<= 0)`.
 * - `FeedbackDelay` enforces `[0, opts.maxDelay ?? 1]`.
 * - `Freeverb.dampening` is a plain `number` property (not a `Param`).
 * - `Phaser` enforces `baseFrequency * 2 ** octaves <= 24000` (Nyquist at 48 kHz).
 * - Scheduled automation (`linearRampToValueAtTime`) records whether `setValueAtTime` or
 *   `setRampPoint` anchored the ramp first.
 */
function createSpecStrictTone() {
  const scheduledAnchors: string[] = [];
  const scheduledRamps: string[] = [];
  const createdFreeverbs: Array<{ dampening: number }> = [];

  class StrictParam {
    value: number;
    readonly units: string;
    readonly convert: boolean;
    readonly minValue: number;
    readonly maxValue: number;
    private readonly name: string;

    constructor(opts: {
      name: string;
      value: number;
      units?: string;
      convert?: boolean;
      minValue?: number;
      maxValue?: number;
    }) {
      this.name = opts.name;
      this.value = opts.value;
      this.units = opts.units ?? 'number';
      this.convert = opts.convert ?? true;
      this.minValue = opts.minValue ?? -Infinity;
      this.maxValue = opts.maxValue ?? Infinity;
    }

    private assertValid(v: number) {
      if (!Number.isFinite(v)) {
        throw new TypeError(`Non-finite value for ${this.name}: ${String(v)}`);
      }
      if (v < this.minValue || v > this.maxValue) {
        throw new RangeError(
          `Value ${v} for ${this.name} out of [${this.minValue}, ${this.maxValue}]`
        );
      }
    }

    setValueAtTime = vi.fn((v: number, _time: number) => {
      this.assertValid(v);
      this.value = v;
      scheduledAnchors.push(this.name);
    });

    setRampPoint = vi.fn((_time?: number) => {
      scheduledAnchors.push(this.name);
    });

    linearRampToValueAtTime = vi.fn((v: number, _time: number) => {
      this.assertValid(v);
      this.value = v;
      scheduledRamps.push(this.name);
    });

    linearRampTo = vi.fn((v: number, _rampTime: number) => {
      this.assertValid(v);
      this.value = v;
    });

    exponentialRampTo = vi.fn((v: number, _rampTime: number) => {
      this.assertValid(v);
      if (v <= 0) {
        throw new RangeError(
          `exponentialRampToValueAtTime(${v}) failed: target value must be strictly positive.`
        );
      }
      this.value = v;
    });

    rampTo = vi.fn((v: number, rampTime = 0.1) => {
      if (this.units === 'frequency' || this.units === 'bpm' || this.units === 'decibels') {
        this.exponentialRampTo(v, rampTime);
      } else {
        this.linearRampTo(v, rampTime);
      }
    });
  }

  class StrictGain {
    gain: StrictParam;
    connect = vi.fn(() => this);
    disconnect = vi.fn();
    dispose = vi.fn();
    constructor(val = 1) {
      this.gain = new StrictParam({ name: 'gain', value: val, minValue: 0 });
    }
  }

  class StrictFilter {
    frequency: StrictParam;
    Q: StrictParam;
    wet: StrictParam;
    type: string;
    connect = vi.fn(() => this);
    dispose = vi.fn();
    constructor(opts: { frequency: number; Q: number; type: string }) {
      this.frequency = new StrictParam({
        name: 'filter.frequency',
        value: opts.frequency,
        units: 'frequency',
        minValue: 0,
        maxValue: 24000,
      });
      this.Q = new StrictParam({
        name: 'filter.Q',
        value: opts.Q,
        minValue: 0.0001,
        maxValue: 1000,
      });
      this.wet = new StrictParam({ name: 'filter.wet', value: 1, minValue: 0, maxValue: 1 });
      this.type = opts.type;
    }
  }

  class StrictEQ3 {
    low: StrictParam;
    mid: StrictParam;
    high: StrictParam;
    lowFrequency: StrictParam;
    highFrequency: StrictParam;
    connect = vi.fn(() => this);
    dispose = vi.fn();
    constructor(opts: {
      low: number;
      mid: number;
      high: number;
      lowFrequency: number;
      highFrequency: number;
    }) {
      this.low = new StrictParam({
        name: 'eq3.low',
        value: opts.low,
        units: 'decibels',
        convert: true,
      });
      this.mid = new StrictParam({
        name: 'eq3.mid',
        value: opts.mid,
        units: 'decibels',
        convert: true,
      });
      this.high = new StrictParam({
        name: 'eq3.high',
        value: opts.high,
        units: 'decibels',
        convert: true,
      });
      this.lowFrequency = new StrictParam({
        name: 'eq3.lowFrequency',
        value: opts.lowFrequency,
        units: 'frequency',
        minValue: 0,
        maxValue: 24000,
      });
      this.highFrequency = new StrictParam({
        name: 'eq3.highFrequency',
        value: opts.highFrequency,
        units: 'frequency',
        minValue: 0,
        maxValue: 24000,
      });
    }
  }

  class StrictChorus {
    frequency: StrictParam;
    depth: number;
    delayTime: number;
    wet: StrictParam;
    start = vi.fn();
    connect = vi.fn(() => this);
    dispose = vi.fn();
    constructor(opts: { frequency: number; depth: number; delayTime: number; wet: number }) {
      this.frequency = new StrictParam({
        name: 'chorus.frequency',
        value: opts.frequency,
        units: 'frequency',
        minValue: 0,
        maxValue: 24000,
      });
      this.depth = opts.depth;
      this.delayTime = opts.delayTime;
      this.wet = new StrictParam({ name: 'chorus.wet', value: opts.wet, minValue: 0, maxValue: 1 });
    }
  }

  class StrictPhaser {
    frequency: StrictParam;
    private _octaves: number;
    private _baseFrequency: number;
    wet: StrictParam;
    connect = vi.fn(() => this);
    dispose = vi.fn();
    constructor(opts: { frequency: number; octaves: number; baseFrequency: number; wet: number }) {
      this.frequency = new StrictParam({
        name: 'phaser.frequency',
        value: opts.frequency,
        units: 'frequency',
        minValue: 0,
        maxValue: 24000,
      });
      this._octaves = opts.octaves;
      this._baseFrequency = opts.baseFrequency;
      this.wet = new StrictParam({ name: 'phaser.wet', value: opts.wet, minValue: 0, maxValue: 1 });
      this.assertNyquist();
    }
    private assertNyquist() {
      const top = this._baseFrequency * 2 ** this._octaves;
      if (top > 24000) {
        throw new RangeError(`Phaser top frequency ${top} exceeds Nyquist 24000 Hz`);
      }
    }
    get octaves() {
      return this._octaves;
    }
    set octaves(v: number) {
      this._octaves = v;
      this.assertNyquist();
    }
    get baseFrequency() {
      return this._baseFrequency;
    }
    set baseFrequency(v: number) {
      this._baseFrequency = v;
      this.assertNyquist();
    }
  }

  class StrictTremoloOrVibrato {
    frequency: StrictParam;
    depth: StrictParam;
    wet: StrictParam;
    start = vi.fn();
    connect = vi.fn(() => this);
    dispose = vi.fn();
    constructor(opts: { frequency: number; depth: number; wet: number }) {
      this.frequency = new StrictParam({
        name: 'mod.frequency',
        value: opts.frequency,
        units: 'frequency',
        minValue: 0,
        maxValue: 24000,
      });
      this.depth = new StrictParam({
        name: 'mod.depth',
        value: opts.depth,
        minValue: 0,
        maxValue: 1,
      });
      this.wet = new StrictParam({ name: 'mod.wet', value: opts.wet, minValue: 0, maxValue: 1 });
    }
  }

  class StrictDistortion {
    distortion: number;
    wet: StrictParam;
    connect = vi.fn(() => this);
    dispose = vi.fn();
    constructor(opts: { distortion: number; wet: number }) {
      this.distortion = opts.distortion;
      this.wet = new StrictParam({ name: 'dist.wet', value: opts.wet, minValue: 0, maxValue: 1 });
    }
  }

  class StrictFeedbackDelay {
    delayTime: StrictParam;
    feedback: StrictParam;
    wet: StrictParam;
    connect = vi.fn(() => this);
    dispose = vi.fn();
    constructor(opts: { delayTime: number; feedback: number; wet: number; maxDelay?: number }) {
      const maxDelay = opts.maxDelay ?? 1;
      this.delayTime = new StrictParam({
        name: 'delay.delayTime',
        value: opts.delayTime,
        minValue: 0,
        maxValue: maxDelay,
      });
      this.feedback = new StrictParam({
        name: 'delay.feedback',
        value: opts.feedback,
        minValue: 0,
        maxValue: 1,
      });
      this.wet = new StrictParam({ name: 'delay.wet', value: opts.wet, minValue: 0, maxValue: 1 });
    }
  }

  class StrictFreeverb {
    roomSize: StrictParam;
    dampening: number;
    wet: StrictParam;
    connect = vi.fn(() => this);
    dispose = vi.fn();
    constructor(opts: { roomSize: number; dampening: number; wet: number }) {
      this.roomSize = new StrictParam({
        name: 'freeverb.roomSize',
        value: opts.roomSize,
        minValue: 0,
        maxValue: 1,
      });
      this.dampening = opts.dampening;
      this.wet = new StrictParam({
        name: 'freeverb.wet',
        value: opts.wet,
        minValue: 0,
        maxValue: 1,
      });
      createdFreeverbs.push(this);
    }
  }

  class StrictCompressor {
    threshold: StrictParam;
    ratio: StrictParam;
    attack: StrictParam;
    release: StrictParam;
    connect = vi.fn(() => this);
    dispose = vi.fn();
    constructor(opts: { threshold: number; ratio: number; attack: number; release: number }) {
      // Matches tone@15.1.22 Compressor.js:26-68 exactly (`convert: false, units: 'decibels'`).
      this.threshold = new StrictParam({
        name: 'compressor.threshold',
        value: opts.threshold,
        units: 'decibels',
        convert: false,
        minValue: -100,
        maxValue: 0,
      });
      this.ratio = new StrictParam({
        name: 'compressor.ratio',
        value: opts.ratio,
        convert: false,
        minValue: 1,
        maxValue: 20,
      });
      this.attack = new StrictParam({
        name: 'compressor.attack',
        value: opts.attack,
        minValue: 0,
        maxValue: 1,
      });
      this.release = new StrictParam({
        name: 'compressor.release',
        value: opts.release,
        minValue: 0,
        maxValue: 1,
      });
    }
  }

  return {
    scheduledAnchors,
    scheduledRamps,
    createdFreeverbs,
    tone: {
      Gain: StrictGain,
      Filter: StrictFilter,
      EQ3: StrictEQ3,
      Chorus: StrictChorus,
      Phaser: StrictPhaser,
      Tremolo: StrictTremoloOrVibrato,
      Vibrato: StrictTremoloOrVibrato,
      Distortion: StrictDistortion,
      FeedbackDelay: StrictFeedbackDelay,
      Freeverb: StrictFreeverb,
      Compressor: StrictCompressor,
    } as never,
  };
}

describe('insertFxFactory spec-strict Tone/WebAudio contracts', () => {
  it('constructs and sweeps every INSERT_FX_REGISTRY param across min/max/out-of-bounds without throwing', () => {
    const strict = createSpecStrictTone();

    for (const typeId of INSERT_FX_TYPES) {
      const descriptor = INSERT_FX_REGISTRY[typeId];
      const slot = createInsertFxSlot(`slot-${typeId}`, typeId);
      const instance = createInsertFxSync(strict.tone, slot);

      for (const spec of descriptor.params) {
        const sweep = [
          spec.min,
          spec.default,
          spec.max,
          spec.min - 100,
          spec.max + 100,
          0,
          -0,
          Number.NaN,
          Number.POSITIVE_INFINITY,
          Number.NEGATIVE_INFINITY,
        ];
        for (const candidate of sweep) {
          expect(() => instance.setParam(spec.key, candidate, 0.008)).not.toThrow();
        }
      }

      instance.setEnabled(false, 0.008);
      instance.setEnabled(true, 0.008);
      instance.dispose();
    }
  });

  it('updates Freeverb.dampening directly when dampeningHz changes', () => {
    const strict = createSpecStrictTone();
    const slot = createInsertFxSlot('rev-1', 'reverb');
    const instance = createInsertFxSync(strict.tone, slot);

    instance.setParam('dampeningHz', 6000, 0.008);
    expect(strict.createdFreeverbs[0]?.dampening).toBe(6000);
    instance.dispose();
  });

  it('anchors scheduled automation ramps before linearRampToValueAtTime', () => {
    const strict = createSpecStrictTone();
    const slot = createInsertFxSlot('flt-1', 'filter');
    const instance = createInsertFxSync(strict.tone, slot);
    strict.scheduledAnchors.length = 0;
    strict.scheduledRamps.length = 0;

    instance.setParam('cutoffHz', 4800, 0.05, 1.5);
    expect(strict.scheduledRamps).toContain('filter.frequency');
    expect(strict.scheduledAnchors).toContain('filter.frequency');
    instance.dispose();
  });
});
