import type { InsertFxSlot } from './audioSchema';
import { getInsertFxDescriptor, type InsertFxTypeId } from './insertFxRegistry';
import { clampAudioNumber, safeRampParam } from './safeParam';
import { getWorkletFxSpec } from './workletFxCatalog';
import {
  connectWorkletToDestination,
  createWorkletNode,
  ensureWorkletModule,
  resolveRawAudioContext,
  supportsAudioWorklet,
  type WorkletHostDeps,
  type WorkletNodeLike,
} from './workletHost';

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
  workletHostDeps?: WorkletHostDeps;
  onWorkletError?: (message: string, detail?: string) => void;
}

let globalWorkletFxErrorHandler: ((message: string, detail?: string) => void) | undefined;

/** Registers a global fault handler for worklet insert FX `processorerror` / load failures. */
export function setWorkletInsertFxErrorHandler(
  handler: ((message: string, detail?: string) => void) | undefined
): void {
  globalWorkletFxErrorHandler = handler;
}

const MAX_DELAY_SECONDS = 1.5;
const NYQUIST_SAFE_HZ = 20000;
const DISTORTION_EPSILON = 0.002;

function connectNodes(tone: ToneModule, from: unknown, to: unknown): void {
  const toneConnect = (tone as unknown as { connect?: (a: unknown, b: unknown) => void }).connect;
  if (typeof toneConnect === 'function') {
    toneConnect(from, to);
    return;
  }
  const src = from as { connect?: (dest: unknown) => void } | undefined;
  src?.connect?.(to);
}

function specBounds(
  type: InsertFxTypeId,
  key: string
): { min: number; max: number; fallback: number } {
  if (key === 'mix') {
    return { min: 0, max: 1, fallback: 0.5 };
  }
  const spec = getInsertFxDescriptor(type).params.find((p) => p.key === key);
  if (!spec) {
    return { min: -Infinity, max: Infinity, fallback: 0 };
  }
  return { min: spec.min, max: spec.max, fallback: spec.default };
}

function clampSpecValue(type: InsertFxTypeId, key: string, value: number): number {
  const { min, max, fallback } = specBounds(type, key);
  return clampAudioNumber(value, min, max, fallback);
}

function setNodeParam(
  param: unknown,
  value: number,
  bounds: { min: number; max: number; fallback: number },
  rampSeconds = 0.008,
  atAudioTime?: number
): void {
  safeRampParam(param, value, {
    rampSeconds,
    atAudioTime,
    min: bounds.min,
    max: bounds.max,
    fallback: bounds.fallback,
  });
}

function safePhaserTop(baseHz: number, octaves: number): { baseHz: number; octaves: number } {
  const safeBase = clampAudioNumber(baseHz, 80, 2000, 350);
  const maxOctaves = Math.max(1, Math.log2(NYQUIST_SAFE_HZ / safeBase));
  const safeOct = clampAudioNumber(octaves, 1, Math.min(6, maxOctaves), 3);
  return { baseHz: safeBase, octaves: safeOct };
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
              frequency: clampSpecValue('filter', 'cutoffHz', p.cutoffHz ?? 2400),
              Q: clampSpecValue('filter', 'q', p.q ?? 1),
              type: (p.mode ?? 0) < 0.5 ? 'lowpass' : (p.mode ?? 0) < 1.5 ? 'bandpass' : 'highpass',
            })
          : undefined;
      case 'eq3':
        return t.EQ3
          ? new t.EQ3({
              low: clampSpecValue('eq3', 'lowDb', p.lowDb ?? 0),
              mid: clampSpecValue('eq3', 'midDb', p.midDb ?? 0),
              high: clampSpecValue('eq3', 'highDb', p.highDb ?? 0),
              lowFrequency: clampSpecValue('eq3', 'lowFreqHz', p.lowFreqHz ?? 320),
              highFrequency: clampSpecValue('eq3', 'highFreqHz', p.highFreqHz ?? 3200),
            })
          : undefined;
      case 'chorus':
        return t.Chorus
          ? new t.Chorus({
              frequency: clampSpecValue('chorus', 'rateHz', p.rateHz ?? 1.5),
              depth: clampSpecValue('chorus', 'depth', p.depth ?? 0.5),
              delayTime: clampSpecValue('chorus', 'delayMs', p.delayMs ?? 3.5),
              wet: clampAudioNumber(p.mix ?? slot.mix ?? 0.4, 0, 1, 0.4),
            })
          : undefined;
      case 'phaser': {
        if (!t.Phaser) {
          return undefined;
        }
        const safe = safePhaserTop(p.baseHz ?? 350, p.octaves ?? 3);
        return new t.Phaser({
          frequency: clampSpecValue('phaser', 'rateHz', p.rateHz ?? 0.5),
          octaves: safe.octaves,
          baseFrequency: safe.baseHz,
          wet: clampAudioNumber(p.mix ?? slot.mix ?? 0.5, 0, 1, 0.5),
        });
      }
      case 'tremolo':
        return t.Tremolo
          ? new t.Tremolo({
              frequency: clampSpecValue('tremolo', 'rateHz', p.rateHz ?? 4),
              depth: clampSpecValue('tremolo', 'depth', p.depth ?? 0.6),
              wet: clampAudioNumber(p.mix ?? slot.mix ?? 1, 0, 1, 1),
            })
          : undefined;
      case 'vibrato':
        return t.Vibrato
          ? new t.Vibrato({
              frequency: clampSpecValue('vibrato', 'rateHz', p.rateHz ?? 5),
              depth: clampSpecValue('vibrato', 'depth', p.depth ?? 0.15),
              wet: clampAudioNumber(p.mix ?? slot.mix ?? 1, 0, 1, 1),
            })
          : undefined;
      case 'distortion':
        return t.Distortion
          ? new t.Distortion({
              distortion: clampSpecValue('distortion', 'drive', p.drive ?? 0.35),
              wet: clampAudioNumber(p.mix ?? slot.mix ?? 1, 0, 1, 1),
            })
          : undefined;
      case 'delay':
        return t.FeedbackDelay
          ? new t.FeedbackDelay({
              delayTime: clampSpecValue('delay', 'delayTimeSec', p.delayTimeSec ?? 0.25),
              maxDelay: MAX_DELAY_SECONDS,
              feedback: clampSpecValue('delay', 'feedback', p.feedback ?? 0.35),
              wet: clampAudioNumber(p.mix ?? slot.mix ?? 0.3, 0, 1, 0.3),
            })
          : undefined;
      case 'reverb':
        return t.Freeverb
          ? new t.Freeverb({
              roomSize: clampSpecValue('reverb', 'roomSize', p.roomSize ?? 0.75),
              dampening: clampSpecValue('reverb', 'dampeningHz', p.dampeningHz ?? 3500),
              wet: clampAudioNumber(p.mix ?? slot.mix ?? 0.35, 0, 1, 0.35),
            })
          : undefined;
      case 'compressor':
        return t.Compressor
          ? new t.Compressor({
              threshold: clampSpecValue('compressor', 'thresholdDb', p.thresholdDb ?? -18),
              ratio: clampSpecValue('compressor', 'ratio', p.ratio ?? 4),
              attack: clampSpecValue('compressor', 'attackSec', p.attackSec ?? 0.01),
              release: clampSpecValue('compressor', 'releaseSec', p.releaseSec ?? 0.2),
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
  const bounds = specBounds(type, key);
  const clamped = clampAudioNumber(value, bounds.min, bounds.max, bounds.fallback);

  try {
    if (key === 'mix' && 'wet' in fxNode) {
      setNodeParam(fxNode.wet, clamped, bounds, rampSeconds, atAudioTime);
      return;
    }
    switch (type) {
      case 'filter':
        if (key === 'cutoffHz') {
          setNodeParam(fxNode.frequency, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'q') {
          setNodeParam(fxNode.Q, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'mode') {
          fxNode.type = clamped < 0.5 ? 'lowpass' : clamped < 1.5 ? 'bandpass' : 'highpass';
        }
        return;
      case 'eq3':
        if (key === 'lowDb') {
          setNodeParam(fxNode.low, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'midDb') {
          setNodeParam(fxNode.mid, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'highDb') {
          setNodeParam(fxNode.high, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'lowFreqHz') {
          setNodeParam(fxNode.lowFrequency, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'highFreqHz') {
          setNodeParam(fxNode.highFrequency, clamped, bounds, rampSeconds, atAudioTime);
        }
        return;
      case 'chorus':
        if (key === 'rateHz') {
          setNodeParam(fxNode.frequency, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'depth') {
          fxNode.depth = clamped;
        } else if (key === 'delayMs') {
          fxNode.delayTime = clamped;
        }
        return;
      case 'phaser':
        if (key === 'rateHz') {
          setNodeParam(fxNode.frequency, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'octaves') {
          const base = typeof fxNode.baseFrequency === 'number' ? fxNode.baseFrequency : 350;
          const safe = safePhaserTop(base, clamped);
          fxNode.octaves = safe.octaves;
        } else if (key === 'baseHz') {
          const oct = typeof fxNode.octaves === 'number' ? fxNode.octaves : 3;
          const safe = safePhaserTop(clamped, oct);
          if (safe.octaves < oct) {
            fxNode.octaves = safe.octaves;
          }
          fxNode.baseFrequency = safe.baseHz;
        }
        return;
      case 'tremolo':
      case 'vibrato':
        if (key === 'rateHz') {
          setNodeParam(fxNode.frequency, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'depth') {
          setNodeParam(fxNode.depth, clamped, bounds, rampSeconds, atAudioTime);
        }
        return;
      case 'distortion':
        if (key === 'drive') {
          const prev = typeof fxNode.distortion === 'number' ? fxNode.distortion : NaN;
          if (!Number.isFinite(prev) || Math.abs(clamped - prev) >= DISTORTION_EPSILON) {
            fxNode.distortion = clamped;
          }
        }
        return;
      case 'delay':
        if (key === 'delayTimeSec') {
          setNodeParam(fxNode.delayTime, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'feedback') {
          setNodeParam(fxNode.feedback, clamped, bounds, rampSeconds, atAudioTime);
        }
        return;
      case 'reverb':
        if (key === 'roomSize') {
          setNodeParam(fxNode.roomSize, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'dampeningHz') {
          if (typeof fxNode.dampening === 'number') {
            fxNode.dampening = clamped;
          } else {
            setNodeParam(fxNode.dampening, clamped, bounds, rampSeconds, atAudioTime);
          }
        }
        return;
      case 'compressor':
        if (key === 'thresholdDb') {
          setNodeParam(fxNode.threshold, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'ratio') {
          setNodeParam(fxNode.ratio, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'attackSec') {
          setNodeParam(fxNode.attack, clamped, bounds, rampSeconds, atAudioTime);
        } else if (key === 'releaseSec') {
          setNodeParam(fxNode.release, clamped, bounds, rampSeconds, atAudioTime);
        }
    }
  } catch {
    // Isolate WebAudio/Tone param exceptions so UI parameter drags never crash the page.
  }
}

function createWorkletInsertFxSync(
  tone: ToneModule,
  slot: InsertFxSlot,
  hostDeps?: WorkletHostDeps,
  onWorkletError?: (message: string, detail?: string) => void
): InsertFxInstance {
  const input = new tone.Gain(1);
  const output = new tone.Gain(1);
  // Start dry-through until the worklet node resolves, then click-guard crossfade to wet if enabled.
  const dryGain = new tone.Gain(1);
  const wetGain = new tone.Gain(0);

  connectNodes(tone, input, dryGain);
  connectNodes(tone, dryGain, output);
  connectNodes(tone, wetGain, output);

  const spec = getWorkletFxSpec(slot.type);
  const paramValues: Record<string, number> = {};
  for (const paramSpec of getInsertFxDescriptor(slot.type).params) {
    paramValues[paramSpec.key] = clampSpecValue(
      slot.type,
      paramSpec.key,
      slot.params[paramSpec.key] ??
        (paramSpec.key === 'mix' ? (slot.mix ?? paramSpec.default) : paramSpec.default)
    );
  }
  if (slot.mix !== undefined) {
    paramValues.mix = clampAudioNumber(slot.mix, 0, 1, 0.5);
  }

  let enabled = slot.enabled;
  let disposed = false;
  let workletNode: WorkletNodeLike | null = null;
  const errCb = onWorkletError ?? globalWorkletFxErrorHandler;

  const applyWorkletParam = (
    node: WorkletNodeLike,
    key: string,
    value: number,
    rampSeconds: number,
    atAudioTime?: number
  ) => {
    const param = node.parameters?.get(key);
    if (!param) {
      return;
    }
    setNodeParam(param, value, specBounds(slot.type, key), rampSeconds, atAudioTime);
  };

  const rawCtx = resolveRawAudioContext(tone);
  if (spec && rawCtx && (hostDeps || supportsAudioWorklet(rawCtx))) {
    void ensureWorkletModule(rawCtx, spec.moduleKey, spec.url, hostDeps)
      .then(() => {
        if (disposed) {
          return;
        }
        const node = createWorkletNode(
          rawCtx,
          spec.processorName,
          {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          },
          errCb,
          hostDeps
        );
        workletNode = node;
        connectNodes(tone, input, node);
        connectWorkletToDestination(node, wetGain, tone);
        for (const [key, val] of Object.entries(paramValues)) {
          applyWorkletParam(node, key, val, 0);
        }
        if (enabled) {
          setNodeParam(wetGain.gain, 1, { min: 0, max: 1, fallback: 1 }, 0.012);
          setNodeParam(dryGain.gain, 0, { min: 0, max: 1, fallback: 0 }, 0.012);
        }
      })
      .catch((error) => {
        if (!disposed) {
          const detail = error instanceof Error ? error.message : String(error);
          errCb?.(`Failed to load worklet insert FX (${slot.type})`, detail);
        }
      });
  }

  return {
    id: slot.id,
    type: slot.type,
    input,
    output,
    setParam(key, value, rampSeconds = 0.008, atAudioTime) {
      const clamped = clampSpecValue(slot.type, key, value);
      paramValues[key] = clamped;
      if (workletNode) {
        applyWorkletParam(workletNode, key, clamped, rampSeconds, atAudioTime);
      }
    },
    setEnabled(nextEnabled, rampSeconds = 0.008) {
      enabled = nextEnabled;
      if (!workletNode) {
        return;
      }
      setNodeParam(wetGain.gain, enabled ? 1 : 0, { min: 0, max: 1, fallback: 1 }, rampSeconds);
      setNodeParam(dryGain.gain, enabled ? 0 : 1, { min: 0, max: 1, fallback: 0 }, rampSeconds);
    },
    dispose() {
      disposed = true;
      if (workletNode) {
        try {
          workletNode.disconnect();
        } catch {
          // Ignore disconnect errors on already-detached nodes.
        }
        workletNode = null;
      }
      input.dispose();
      output.dispose();
      dryGain.dispose();
      wetGain.dispose();
    },
  };
}

/**
 * Synchronous insert builder with click-free dry/wet bypass routing.
 * For `backend: 'worklet'` slots, returns a dry-through wrapper immediately and crossfades to the
 * `AudioWorkletNode` over 12 ms once its module finishes loading.
 */
export function createInsertFxSync(
  tone: ToneModule,
  slot: InsertFxSlot,
  hostDeps?: WorkletHostDeps,
  onWorkletError?: (message: string, detail?: string) => void
): InsertFxInstance {
  if (getInsertFxDescriptor(slot.type).backend === 'worklet') {
    return createWorkletInsertFxSync(tone, slot, hostDeps, onWorkletError);
  }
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
    try {
      if (typeof (fxNode as { start?: () => void }).start === 'function') {
        (fxNode as { start: () => void }).start();
      }
    } catch {
      // Ignore LFO start failures on minimal fakes.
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
      setNodeParam(wetGain.gain, enabled ? 1 : 0, { min: 0, max: 1, fallback: 1 }, rampSeconds);
      setNodeParam(dryGain.gain, enabled ? 0 : 1, { min: 0, max: 1, fallback: 0 }, rampSeconds);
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
  return createInsertFxSync(deps.tone, slot, deps.workletHostDeps, deps.onWorkletError);
}
