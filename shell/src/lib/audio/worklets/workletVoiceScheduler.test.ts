import { describe, expect, it } from 'vitest';
import {
  type WorkletVoiceCallbacks,
  WorkletVoiceScheduler,
  type WorkletVoiceSchedulerOptions,
} from './workletVoiceScheduler';

const SAMPLE_RATE = 48_000;
const BLOCK_SIZE = 128;

interface Harness {
  scheduler: WorkletVoiceScheduler;
  log: string[];
  activeVoices: Set<string>;
  stopAllCalls: number;
  renderLengths: number[];
}

function createHarness(options?: WorkletVoiceSchedulerOptions): Harness {
  const log: string[] = [];
  const activeVoices = new Set<string>();
  const renderLengths: number[] = [];
  const harness: Harness = {
    scheduler: null as unknown as WorkletVoiceScheduler,
    log,
    activeVoices,
    stopAllCalls: 0,
    renderLengths,
  };

  const callbacks: WorkletVoiceCallbacks = {
    noteOn(id, freqHz, velocity) {
      activeVoices.add(id);
      log.push(`noteOn:${id}@${freqHz}:${velocity}`);
    },
    noteOff(id) {
      activeVoices.delete(id);
      log.push(`noteOff:${id}`);
    },
    glide(id, targetHz, glideSeconds) {
      log.push(`glide:${id}@${targetHz}:${glideSeconds}`);
    },
    stopAll() {
      activeVoices.clear();
      harness.stopAllCalls += 1;
      log.push('stopAll');
    },
    render(outL, outR) {
      const len = Math.min(outL.length, outR.length);
      renderLengths.push(len);
      log.push(`render:${len}`);
      const level = activeVoices.size;
      for (let i = 0; i < len; i += 1) {
        outL[i] = level;
        outR[i] = level;
      }
    },
  };

  harness.scheduler = new WorkletVoiceScheduler(callbacks, options);
  return harness;
}

describe('WorkletVoiceScheduler', () => {
  it('slices a block with sub-block sample accuracy around noteOn and noteOff', () => {
    const h = createHarness();
    const t0 = 1.0;
    const onTime = t0 + 37 / SAMPLE_RATE;
    const offTime = t0 + 91 / SAMPLE_RATE;

    h.scheduler.handleMessage(
      { type: 'noteOn', id: 'v1', freqHz: 440, velocity: 0.75, atTime: onTime },
      t0
    );
    h.scheduler.handleMessage({ type: 'noteOff', id: 'v1', atTime: offTime }, t0);

    const outL = new Float32Array(BLOCK_SIZE);
    const outR = new Float32Array(BLOCK_SIZE);
    h.scheduler.processBlock(t0, SAMPLE_RATE, outL, outR);

    expect(h.renderLengths).toEqual([37, 54, 37]);
    expect(h.log).toEqual([
      'render:37',
      'noteOn:v1@440:0.75',
      'render:54',
      'noteOff:v1',
      'render:37',
    ]);
    expect(h.scheduler.queuedCount).toBe(0);

    for (let i = 0; i < 37; i += 1) {
      expect(outL[i]).toBe(0);
      expect(outR[i]).toBe(0);
    }
    for (let i = 37; i < 91; i += 1) {
      expect(outL[i]).toBe(1);
      expect(outR[i]).toBe(1);
    }
    for (let i = 91; i < BLOCK_SIZE; i += 1) {
      expect(outL[i]).toBe(0);
      expect(outR[i]).toBe(0);
    }
  });

  it('dispatches multiple events at the same sample offset without zero-length render calls', () => {
    const h = createHarness();
    const t0 = 0;
    const chordTime = 20 / SAMPLE_RATE;

    h.scheduler.handleMessage({ type: 'noteOn', id: 'c', freqHz: 261.63, atTime: chordTime }, t0);
    h.scheduler.handleMessage({ type: 'noteOn', id: 'e', freqHz: 329.63, atTime: chordTime }, t0);
    h.scheduler.handleMessage({ type: 'noteOn', id: 'g', freqHz: 392, atTime: chordTime }, t0);

    const outL = new Float32Array(BLOCK_SIZE);
    const outR = new Float32Array(BLOCK_SIZE);
    h.scheduler.processBlock(t0, SAMPLE_RATE, outL, outR);

    expect(h.renderLengths).toEqual([20, 108]);
    expect(h.renderLengths.every((len) => len > 0)).toBe(true);
    expect(h.log).toEqual([
      'render:20',
      'noteOn:c@261.63:0.8',
      'noteOn:e@329.63:0.8',
      'noteOn:g@392:0.8',
      'render:108',
    ]);
    expect(outL[19]).toBe(0);
    expect(outL[20]).toBe(3);
  });

  it('sorts out-of-order events, defers blockEnd to next block, and clamps past to 0', () => {
    const h = createHarness();
    const t0 = 2.0;
    const blockDuration = BLOCK_SIZE / SAMPLE_RATE;
    const blockEnd = t0 + blockDuration;

    // Enqueue out of chronological order, including one at exact blockEnd
    h.scheduler.handleMessage({ type: 'noteOn', id: 'next', freqHz: 500, atTime: blockEnd }, t0);
    h.scheduler.handleMessage(
      { type: 'noteOn', id: 'late', freqHz: 300, atTime: t0 + 80 / SAMPLE_RATE },
      t0
    );
    h.scheduler.handleMessage(
      { type: 'noteOn', id: 'early', freqHz: 200, atTime: t0 + 10 / SAMPLE_RATE },
      t0
    );
    // Enqueue a past-relative-to-block event by calling handleMessage at an earlier clock
    h.scheduler.handleMessage(
      { type: 'noteOn', id: 'past', freqHz: 100, atTime: t0 - 5 / SAMPLE_RATE },
      t0 - 10 / SAMPLE_RATE
    );

    const outL = new Float32Array(BLOCK_SIZE);
    const outR = new Float32Array(BLOCK_SIZE);
    h.scheduler.processBlock(t0, SAMPLE_RATE, outL, outR);

    expect(h.log).toEqual([
      'noteOn:past@100:0.8',
      'render:10',
      'noteOn:early@200:0.8',
      'render:70',
      'noteOn:late@300:0.8',
      'render:48',
    ]);
    expect(h.scheduler.queuedCount).toBe(1);

    h.log.length = 0;
    h.renderLengths.length = 0;
    h.scheduler.processBlock(blockEnd, SAMPLE_RATE, outL, outR);

    expect(h.log).toEqual(['noteOn:next@500:0.8', 'render:128']);
    expect(h.scheduler.queuedCount).toBe(0);
  });

  it('keeps backingQueue and slot refs identical across processBlock and cancelFuture', () => {
    const h = createHarness({ capacity: 16 });
    const queueRef = h.scheduler.backingQueue;
    const slotRefs = Array.from(queueRef);

    const outL = new Float32Array(BLOCK_SIZE);
    const outR = new Float32Array(BLOCK_SIZE);

    for (let block = 0; block < 6; block += 1) {
      const t = block * (BLOCK_SIZE / SAMPLE_RATE);
      h.scheduler.handleMessage(
        { type: 'noteOn', id: `n${block}`, freqHz: 220 + block * 10, atTime: t + 16 / SAMPLE_RATE },
        t
      );
      h.scheduler.handleMessage(
        { type: 'noteOff', id: `n${block}`, atTime: t + 200 / SAMPLE_RATE },
        t
      );
      h.scheduler.processBlock(t, SAMPLE_RATE, outL, outR);
      if (block % 2 === 1) {
        h.scheduler.handleMessage({ type: 'cancelFuture', afterTime: t + 150 / SAMPLE_RATE }, t);
      }
      expect(h.scheduler.backingQueue).toBe(queueRef);
      for (let i = 0; i < slotRefs.length; i += 1) {
        expect(h.scheduler.backingQueue[i]).toBe(slotRefs[i]);
      }
    }
  });

  it('cancelFuture preserves active voices and pre-cutoff events while dropping >= afterTime', () => {
    const h = createHarness();
    const t0 = 1.0;

    // Active voice started immediately before afterTime
    h.scheduler.handleMessage({ type: 'noteOn', id: 'active', freqHz: 220 }, t0);
    // Queued event strictly before afterTime
    h.scheduler.handleMessage(
      { type: 'noteOn', id: 'keep', freqHz: 330, atTime: t0 + 20 / SAMPLE_RATE },
      t0
    );
    // Queued event at exact afterTime (must be dropped)
    h.scheduler.handleMessage(
      { type: 'noteOn', id: 'drop-eq', freqHz: 440, atTime: t0 + 50 / SAMPLE_RATE },
      t0
    );
    // Queued event after afterTime (must be dropped)
    h.scheduler.handleMessage({ type: 'noteOff', id: 'active', atTime: t0 + 90 / SAMPLE_RATE }, t0);

    h.scheduler.handleMessage({ type: 'cancelFuture', afterTime: t0 + 50 / SAMPLE_RATE }, t0);

    expect(h.stopAllCalls).toBe(0);
    expect(h.activeVoices.has('active')).toBe(true);
    expect(h.scheduler.queuedCount).toBe(1);

    const outL = new Float32Array(BLOCK_SIZE);
    const outR = new Float32Array(BLOCK_SIZE);
    h.scheduler.processBlock(t0, SAMPLE_RATE, outL, outR);

    expect(h.log).toEqual([
      'noteOn:active@220:0.8',
      'render:20',
      'noteOn:keep@330:0.8',
      'render:108',
    ]);
    expect(h.activeVoices.has('active')).toBe(true);
    expect(h.activeVoices.has('keep')).toBe(true);
    expect(outL[0]).toBe(1);
    expect(outL[20]).toBe(2);
  });

  it('stopAll clears the queue and calls callbacks.stopAll()', () => {
    const h = createHarness();
    const t0 = 0;

    h.scheduler.handleMessage({ type: 'noteOn', id: 'a', freqHz: 440 }, t0);
    h.scheduler.handleMessage(
      { type: 'noteOn', id: 'b', freqHz: 550, atTime: t0 + 32 / SAMPLE_RATE },
      t0
    );
    expect(h.scheduler.queuedCount).toBe(1);

    h.scheduler.handleMessage({ type: 'stopAll' }, t0);

    expect(h.scheduler.queuedCount).toBe(0);
    expect(h.stopAllCalls).toBe(1);
    expect(h.activeVoices.size).toBe(0);

    const outL = new Float32Array(BLOCK_SIZE);
    const outR = new Float32Array(BLOCK_SIZE);
    h.scheduler.processBlock(t0, SAMPLE_RATE, outL, outR);

    expect(h.renderLengths).toEqual([BLOCK_SIZE]);
    expect(outL[0]).toBe(0);
  });

  it('drops the oldest queued event on capacity overflow without reallocating backingQueue', () => {
    const h = createHarness({ capacity: 4 });
    const queueRef = h.scheduler.backingQueue;
    const t0 = 0;

    for (let i = 1; i <= 5; i += 1) {
      h.scheduler.handleMessage(
        { type: 'noteOn', id: `v${i}`, freqHz: i * 100, atTime: t0 + (i * 10) / SAMPLE_RATE },
        t0
      );
    }

    expect(h.scheduler.backingQueue).toBe(queueRef);
    expect(h.scheduler.queuedCount).toBe(4);

    const outL = new Float32Array(BLOCK_SIZE);
    const outR = new Float32Array(BLOCK_SIZE);
    h.scheduler.processBlock(t0, SAMPLE_RATE, outL, outR);

    expect(h.log).toEqual([
      'render:20',
      'noteOn:v2@200:0.8',
      'render:10',
      'noteOn:v3@300:0.8',
      'render:10',
      'noteOn:v4@400:0.8',
      'render:10',
      'noteOn:v5@500:0.8',
      'render:78',
    ]);
  });

  it('handles trigger duration clamping and scheduled glide messages', () => {
    const h = createHarness({ minTriggerDurationSec: 0.001 });
    const t0 = 0;

    // Trigger with duration smaller than minTriggerDurationSec (0.001s = 48 samples at 48 kHz)
    h.scheduler.handleMessage(
      { type: 'trigger', id: 't1', freqHz: 440, durationSec: 0.0001, velocity: 0.9 },
      t0
    );
    h.scheduler.handleMessage(
      { type: 'glide', id: 't1', targetHz: 880, glideSeconds: 0.05, atTime: 24 / SAMPLE_RATE },
      t0
    );

    const outL = new Float32Array(BLOCK_SIZE);
    const outR = new Float32Array(BLOCK_SIZE);
    h.scheduler.processBlock(t0, SAMPLE_RATE, outL, outR);

    expect(h.log).toEqual([
      'noteOn:t1@440:0.9',
      'render:24',
      'glide:t1@880:0.05',
      'render:24',
      'noteOff:t1',
      'render:80',
    ]);
  });
});
