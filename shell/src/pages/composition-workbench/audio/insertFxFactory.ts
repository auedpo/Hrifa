import type { InsertFxSlot } from './audioSchema';
import { getInsertFxDescriptor, type InsertFxTypeId } from './insertFxRegistry';

type ToneModule = typeof import('tone');

export interface InsertFxInstance {
  readonly id: string;
  readonly type: InsertFxTypeId;
  readonly input: unknown;
  readonly output: unknown;
  setParam(key: string, value: number, rampSeconds?: number, atAudioTime?: number): void;
  setEnabled(enabled: boolean, rampSeconds?: number): void;
  dispose(): void;
}

export interface CreateInsertFxDeps {
  tone: ToneModule;
  loadWorklet?: (id: string) => Promise<unknown>;
}

interface ParamLike {
  value?: number;
  rampTo?: (value: number, time: number) => void;
  setValueAtTime?: (value: number, time: number) => void;
  linearRampToValueAtTime?: (value: number, time: number) => void;
}

function connectNodes(tone: ToneModule, from: unknown, to: unknown): void {
  const toneConnect = (tone as unknown as { connect?: (a: unknown, b: unknown) => void }).connect;
  if (typeof toneConnect === 'function') {
    toneConnect(from, to);
    return;
  }
  const src = from as { connect?: (dest: unknown) => void } | undefined;
  src?.connect?.(to);
}

function setNodeParam(
  param: unknown,
  value: number,
  rampSeconds = 0.008,
  atAudioTime?: number
): void {
  if (typeof param === 'number') {
    return;
  }
  const p = param as ParamLike | undefined;
  if (!p) {
    return;
  }
  if (atAudioTime !== undefined) {
    if (typeof p.linearRampToValueAtTime === 'function') {
      p.linearRampToValueAtTime(value, atAudioTime);
      return;
    }
    if (typeof p.setValueAtTime === 'function') {
      p.setValueAtTime(value, atAudioTime);
      return;
    }
  }
  if (typeof p.rampTo === 'function') {
    p.rampTo(value, rampSeconds);
    return;
  }
  if ('value' in p) {
    p.value = value;
  }
}

function buildToneFxNode(
  tone: ToneModule,
  slot: InsertFxSlot
): Record<string, unknown> | undefined {
  const t = tone as unknown as Record<
    string,
    (new (...args: unknown[]) => Record<string, unknown>) | undefined
  >;
  const p = slot.params;
  try {
    switch (slot.type) {
      case 'filter':
        return t.Filter
          ? new t.Filter({
              frequency: p.cutoffHz ?? 2400,
              Q: p.q ?? 1,
              type: (p.mode ?? 0) < 0.5 ? 'lowpass' : (p.mode ?? 0) < 1.5 ? 'bandpass' : 'highpass',
            })
          : undefined;
      case 'eq3':
        return t.EQ3
          ? new t.EQ3({
              low: p.lowDb ?? 0,
              mid: p.midDb ?? 0,
              high: p.highDb ?? 0,
              lowFrequency: p.lowFreqHz ?? 320,
              highFrequency: p.highFreqHz ?? 3200,
            })
          : undefined;
      case 'chorus':
        return t.Chorus
          ? new t.Chorus({
              frequency: p.rateHz ?? 1.5,
              depth: p.depth ?? 0.5,
              delayTime: p.delayMs ?? 3.5,
              wet: p.mix ?? slot.mix ?? 0.4,
            })
          : undefined;
      case 'phaser':
        return t.Phaser
          ? new t.Phaser({
              frequency: p.rateHz ?? 0.5,
              octaves: p.octaves ?? 3,
              baseFrequency: p.baseHz ?? 350,
              wet: p.mix ?? slot.mix ?? 0.5,
            })
          : undefined;
      case 'tremolo':
        return t.Tremolo
          ? new t.Tremolo({
              frequency: p.rateHz ?? 4,
              depth: p.depth ?? 0.6,
              wet: p.mix ?? slot.mix ?? 1,
            })
          : undefined;
      case 'vibrato':
        return t.Vibrato
          ? new t.Vibrato({
              frequency: p.rateHz ?? 5,
              depth: p.depth ?? 0.15,
              wet: p.mix ?? slot.mix ?? 1,
            })
          : undefined;
      case 'distortion':
        return t.Distortion
          ? new t.Distortion({
              distortion: p.drive ?? 0.35,
              wet: p.mix ?? slot.mix ?? 1,
            })
          : undefined;
      case 'delay':
        return t.FeedbackDelay
          ? new t.FeedbackDelay({
              delayTime: p.delayTimeSec ?? 0.25,
              feedback: p.feedback ?? 0.35,
              wet: p.mix ?? slot.mix ?? 0.3,
            })
          : undefined;
      case 'reverb':
        return t.Freeverb
          ? new t.Freeverb({
              roomSize: p.roomSize ?? 0.75,
              dampening: p.dampeningHz ?? 3500,
              wet: p.mix ?? slot.mix ?? 0.35,
            })
          : undefined;
      case 'compressor':
        return t.Compressor
          ? new t.Compressor({
              threshold: p.thresholdDb ?? -18,
              ratio: p.ratio ?? 4,
              attack: p.attackSec ?? 0.01,
              release: p.releaseSec ?? 0.2,
            })
          : undefined;
    }
  } catch {
    return undefined;
  }
}

function applyToneParam(
  type: InsertFxTypeId,
  fxNode: Record<string, unknown> | undefined,
  key: string,
  value: number,
  rampSeconds = 0.008,
  atAudioTime?: number
): void {
  if (!fxNode) {
    return;
  }
  if (key === 'mix' && 'wet' in fxNode) {
    setNodeParam(fxNode.wet, value, rampSeconds, atAudioTime);
    return;
  }
  switch (type) {
    case 'filter':
      if (key === 'cutoffHz') {
        setNodeParam(fxNode.frequency, value, rampSeconds, atAudioTime);
      } else if (key === 'q') {
        setNodeParam(fxNode.Q, value, rampSeconds, atAudioTime);
      } else if (key === 'mode') {
        fxNode.type = value < 0.5 ? 'lowpass' : value < 1.5 ? 'bandpass' : 'highpass';
      }
      return;
    case 'eq3':
      if (key === 'lowDb') {
        setNodeParam(fxNode.low, value, rampSeconds, atAudioTime);
      } else if (key === 'midDb') {
        setNodeParam(fxNode.mid, value, rampSeconds, atAudioTime);
      } else if (key === 'highDb') {
        setNodeParam(fxNode.high, value, rampSeconds, atAudioTime);
      } else if (key === 'lowFreqHz') {
        setNodeParam(fxNode.lowFrequency, value, rampSeconds, atAudioTime);
      } else if (key === 'highFreqHz') {
        setNodeParam(fxNode.highFrequency, value, rampSeconds, atAudioTime);
      }
      return;
    case 'chorus':
      if (key === 'rateHz') {
        setNodeParam(fxNode.frequency, value, rampSeconds, atAudioTime);
      } else if (key === 'depth') {
        fxNode.depth = value;
      } else if (key === 'delayMs') {
        fxNode.delayTime = value;
      }
      return;
    case 'phaser':
      if (key === 'rateHz') {
        setNodeParam(fxNode.frequency, value, rampSeconds, atAudioTime);
      } else if (key === 'octaves') {
        fxNode.octaves = value;
      } else if (key === 'baseHz') {
        fxNode.baseFrequency = value;
      }
      return;
    case 'tremolo':
    case 'vibrato':
      if (key === 'rateHz') {
        setNodeParam(fxNode.frequency, value, rampSeconds, atAudioTime);
      } else if (key === 'depth') {
        setNodeParam(fxNode.depth, value, rampSeconds, atAudioTime);
      }
      return;
    case 'distortion':
      if (key === 'drive') {
        fxNode.distortion = value;
      }
      return;
    case 'delay':
      if (key === 'delayTimeSec') {
        setNodeParam(fxNode.delayTime, value, rampSeconds, atAudioTime);
      } else if (key === 'feedback') {
        setNodeParam(fxNode.feedback, value, rampSeconds, atAudioTime);
      }
      return;
    case 'reverb':
      if (key === 'roomSize') {
        setNodeParam(fxNode.roomSize, value, rampSeconds, atAudioTime);
      } else if (key === 'dampeningHz') {
        setNodeParam(fxNode.dampening, value, rampSeconds, atAudioTime);
      }
      return;
    case 'compressor':
      if (key === 'thresholdDb') {
        setNodeParam(fxNode.threshold, value, rampSeconds, atAudioTime);
      } else if (key === 'ratio') {
        setNodeParam(fxNode.ratio, value, rampSeconds, atAudioTime);
      } else if (key === 'attackSec') {
        setNodeParam(fxNode.attack, value, rampSeconds, atAudioTime);
      } else if (key === 'releaseSec') {
        setNodeParam(fxNode.release, value, rampSeconds, atAudioTime);
      }
  }
}

/**
 * Synchronous Tone-backend insert builder with click-free dry/wet bypass routing.
 */
export function createInsertFxSync(tone: ToneModule, slot: InsertFxSlot): InsertFxInstance {
  const input = new tone.Gain(1);
  const output = new tone.Gain(1);
  const dryGain = new tone.Gain(slot.enabled ? 0 : 1);
  const wetGain = new tone.Gain(slot.enabled ? 1 : 0);
  const fxNode = buildToneFxNode(tone, slot);

  connectNodes(tone, input, dryGain);
  connectNodes(tone, dryGain, output);

  if (fxNode) {
    connectNodes(tone, input, fxNode);
    connectNodes(tone, fxNode, wetGain);
    if (typeof (fxNode as { start?: () => void }).start === 'function') {
      (fxNode as { start: () => void }).start();
    }
  } else {
    connectNodes(tone, input, wetGain);
  }
  connectNodes(tone, wetGain, output);

  if (slot.mix !== undefined) {
    applyToneParam(slot.type, fxNode, 'mix', slot.mix, 0);
  }
  for (const [key, val] of Object.entries(slot.params)) {
    applyToneParam(slot.type, fxNode, key, val, 0);
  }

  return {
    id: slot.id,
    type: slot.type,
    input,
    output,
    setParam(key, value, rampSeconds = 0.008, atAudioTime) {
      applyToneParam(slot.type, fxNode, key, value, rampSeconds, atAudioTime);
    },
    setEnabled(enabled, rampSeconds = 0.008) {
      setNodeParam(wetGain.gain, enabled ? 1 : 0, rampSeconds);
      setNodeParam(dryGain.gain, enabled ? 0 : 1, rampSeconds);
    },
    dispose() {
      input.dispose();
      output.dispose();
      dryGain.dispose();
      wetGain.dispose();
      if (fxNode && typeof (fxNode as { dispose?: () => void }).dispose === 'function') {
        (fxNode as { dispose: () => void }).dispose();
      }
    },
  };
}

/**
 * Async-ready backend-agnostic insert factory.
 * Future `'worklet'` descriptors (Arc 2 Airwindows DSP) resolve via `deps.loadWorklet` without changing
 * `PersistentAudioGraph` or persisted `InsertFxSlot` records.
 */
export async function createInsertFx(
  slot: InsertFxSlot,
  deps: CreateInsertFxDeps
): Promise<InsertFxInstance> {
  const descriptor = getInsertFxDescriptor(slot.type);
  if (descriptor.backend === 'worklet' && deps.loadWorklet) {
    await deps.loadWorklet(descriptor.id);
  }
  return createInsertFxSync(deps.tone, slot);
}
