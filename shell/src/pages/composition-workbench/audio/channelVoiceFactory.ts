import type { Gain, PolySynth } from 'tone';
import {
  createCsoundVoice,
  createWorkletSynthVoice,
  getGranularBuffer,
  safeRampParam,
} from '../../../lib/audio';
import type { AdsrEnvelope, SynthPatch } from './audioSchema';
import { recordAudioTelemetryEvent } from './audioTelemetryStore';
import { instrumentDefinition, type SynthInstrumentDefinition } from './instrumentRegistry';
import {
  cancelPolySynthActiveEnvelopes,
  type MonoSynthLike,
  type VoiceHandle,
} from './scheduledVoiceQueue';
import { clampSynthPatch, safeApplyFilterUpdate } from './synthPatchClamp';

export type ToneModuleLike = typeof import('tone');

/** What the engine needs from any voice, whether synthesized or sampled. */
export interface Voice extends VoiceHandle {
  readonly ready?: Promise<void>;
  updatePatch?(patch: SynthPatch): void;
  noteOn?(id: string, hz: number, velocity: number, time?: number): void;
  noteOff?(id: string, time?: number): void;
  glideVoice?(id: string, hz: number, glideSeconds: number): void;
  /**
   * Sampled voices keep ringing after their last note ends. When a session finishes on its own, its buses
   * stay up this long so a note's release plays out instead of being cut at the plan's end.
   */
  tailSeconds?: number;
}

function sameAdsr(a: AdsrEnvelope, b: AdsrEnvelope): boolean {
  return (
    a === b ||
    (a.attack === b.attack &&
      a.decay === b.decay &&
      a.sustain === b.sustain &&
      a.release === b.release)
  );
}

function samePartialAdsr(
  a: Partial<AdsrEnvelope> | undefined,
  b: Partial<AdsrEnvelope> | undefined
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    a.attack === b.attack &&
    a.decay === b.decay &&
    a.sustain === b.sustain &&
    a.release === b.release
  );
}

function sameNumberArray(a: readonly number[], b: readonly number[]): boolean {
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function sameStringRecord(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>
): boolean {
  if (a === b) {
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  for (const key of keysA) {
    if (!Object.hasOwn(b, key) || a[key] !== b[key]) {
      return false;
    }
  }
  return true;
}

export function sameSynthPatch(a: SynthPatch | undefined, b: SynthPatch | undefined): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b || a.kind !== b.kind) {
    return false;
  }
  switch (a.kind) {
    case 'preset':
      return a.instrumentId === (b as Extract<SynthPatch, { kind: 'preset' }>).instrumentId;
    case 'subtractive': {
      const other = b as Extract<SynthPatch, { kind: 'subtractive' }>;
      return (
        a.oscillator === other.oscillator &&
        a.detuneCents === other.detuneCents &&
        a.subLevel === other.subLevel &&
        a.filterCutoffHz === other.filterCutoffHz &&
        a.filterQ === other.filterQ &&
        a.filterType === other.filterType &&
        sameAdsr(a.envelope, other.envelope)
      );
    }
    case 'fm': {
      const other = b as Extract<SynthPatch, { kind: 'fm' }>;
      return (
        a.harmonicity === other.harmonicity &&
        a.modulationIndex === other.modulationIndex &&
        a.carrierType === other.carrierType &&
        a.modulatorType === other.modulatorType &&
        sameAdsr(a.envelope, other.envelope)
      );
    }
    case 'am': {
      const other = b as Extract<SynthPatch, { kind: 'am' }>;
      return (
        a.harmonicity === other.harmonicity &&
        a.carrierType === other.carrierType &&
        a.modulatorType === other.modulatorType &&
        sameAdsr(a.envelope, other.envelope)
      );
    }
    case 'pluck': {
      const other = b as Extract<SynthPatch, { kind: 'pluck' }>;
      return (
        a.attackNoise === other.attackNoise &&
        a.dampeningHz === other.dampeningHz &&
        a.resonance === other.resonance
      );
    }
    case 'additive': {
      const other = b as Extract<SynthPatch, { kind: 'additive' }>;
      return sameNumberArray(a.partials, other.partials) && sameAdsr(a.envelope, other.envelope);
    }
    case 'sampler': {
      const other = b as Extract<SynthPatch, { kind: 'sampler' }>;
      return (
        a.baseUrl === other.baseUrl &&
        samePartialAdsr(a.envelope, other.envelope) &&
        sameStringRecord(a.sampleUrls, other.sampleUrls)
      );
    }
    case 'modal': {
      const other = b as Extract<SynthPatch, { kind: 'modal' }>;
      return (
        sameNumberArray(a.ratios, other.ratios) &&
        a.decaySec === other.decaySec &&
        a.damping === other.damping &&
        a.strikeHardness === other.strikeHardness &&
        a.inharmonicity === other.inharmonicity &&
        a.exciter === other.exciter &&
        a.noiseTone === other.noiseTone &&
        a.attackSec === other.attackSec &&
        a.bodyResonance === other.bodyResonance
      );
    }
    case 'waveguide': {
      const other = b as Extract<SynthPatch, { kind: 'waveguide' }>;
      return (
        a.pluckPosition === other.pluckPosition &&
        a.damping === other.damping &&
        a.brightness === other.brightness &&
        a.exciter === other.exciter &&
        a.stiffness === other.stiffness
      );
    }
    case 'granular': {
      const other = b as Extract<SynthPatch, { kind: 'granular' }>;
      return (
        a.sampleId === other.sampleId &&
        a.position === other.position &&
        a.grainSizeMs === other.grainSizeMs &&
        a.density === other.density &&
        a.scatter === other.scatter &&
        a.spray === other.spray &&
        a.reverse === other.reverse
      );
    }
    case 'csound': {
      const other = b as Extract<SynthPatch, { kind: 'csound' }>;
      return (
        a.presetId === other.presetId &&
        a.orc === other.orc &&
        a.k1 === other.k1 &&
        a.k2 === other.k2 &&
        a.k3 === other.k3 &&
        a.k4 === other.k4
      );
    }
  }
}

export function wrapPolyVoice(poly: PolySynth, onUpdatePatch?: (next: SynthPatch) => void): Voice {
  try {
    (poly as unknown as { maxPolyphony?: number }).maxPolyphony = 12;
  } catch {
    // Ignore read-only maxPolyphony on minimal test fakes.
  }
  const polyLike = poly as unknown as {
    triggerRelease?: (notes: number, time?: number) => unknown;
  };
  return {
    triggerAttackRelease: (frequency, durationSeconds, time, velocity) =>
      poly.triggerAttackRelease(frequency, durationSeconds, time, velocity),
    releaseAll: (time) => poly.releaseAll(time),
    ...(typeof polyLike.triggerRelease === 'function'
      ? { releaseNote: (hz, time) => polyLike.triggerRelease?.(hz, time) }
      : {}),
    cancelFuture: (now) => cancelPolySynthActiveEnvelopes(poly, now),
    dispose: () => poly.dispose(),
    ...(onUpdatePatch ? { updatePatch: onUpdatePatch } : {}),
  };
}

export function createMonophonicSynth(
  tone: ToneModuleLike,
  definition: SynthInstrumentDefinition
): MonoSynthLike | undefined {
  try {
    const instance =
      definition.kind === 'membrane'
        ? new tone.MembraneSynth({
            pitchDecay: definition.pitchDecay,
            octaves: definition.octaves,
            oscillator: { type: definition.oscillator },
            envelope: definition.envelope,
          })
        : new tone.Synth({
            oscillator: { type: definition.oscillator },
            envelope: definition.envelope,
          });
    return instance as unknown as MonoSynthLike;
  } catch {
    return undefined;
  }
}

export function createPolySynthVoice(
  tone: ToneModuleLike,
  definition: SynthInstrumentDefinition,
  destination: Gain
): Voice {
  const poly = (
    definition.kind === 'membrane'
      ? new tone.PolySynth(tone.MembraneSynth, {
          pitchDecay: definition.pitchDecay,
          octaves: definition.octaves,
          oscillator: { type: definition.oscillator },
          envelope: definition.envelope,
        })
      : new tone.PolySynth(tone.Synth, {
          oscillator: { type: definition.oscillator },
          envelope: definition.envelope,
        })
  ).connect(destination) as PolySynth;
  return wrapPolyVoice(poly);
}

export function createPatchSynthVoice(
  tone: ToneModuleLike,
  rawPatch: SynthPatch,
  destination: Gain
): Voice {
  const patch = clampSynthPatch(rawPatch);
  const t = tone as unknown as Record<string, (new (...args: unknown[]) => unknown) | undefined>;
  try {
    if (patch.kind === 'preset') {
      const def = instrumentDefinition(patch.instrumentId);
      if (def.kind === 'synth' || def.kind === 'membrane') {
        return createPolySynthVoice(tone, def, destination);
      }
    }
    if (patch.kind === 'csound') {
      const toneCtx =
        typeof (tone as unknown as { getContext?: () => unknown }).getContext === 'function'
          ? (tone as unknown as { getContext: () => unknown }).getContext()
          : undefined;
      const handle = createCsoundVoice({
        context: toneCtx,
        destination,
        initialParams: {
          presetId: patch.presetId,
          orc: patch.orc,
          k1: patch.k1,
          k2: patch.k2,
          k3: patch.k3,
          k4: patch.k4,
        },
        onError: (detail) => {
          recordAudioTelemetryEvent('playback-error', 'Csound synth failed', detail);
        },
      });
      return {
        ready: handle.ready,
        tailSeconds: handle.tailSeconds,
        triggerAttackRelease: (freq, dur, time, vel) =>
          handle.triggerAttackRelease(freq, dur, time, vel),
        noteOn: (id, hz, vel, time) => handle.noteOn(id, hz, vel, time),
        noteOff: (id, time) => handle.noteOff(id, time),
        releaseAll: () => handle.releaseAll(),
        cancelFuture: () => handle.cancelFuture(),
        dispose: () => handle.dispose(),
        updatePatch: (nextRaw) => {
          const next = clampSynthPatch(nextRaw);
          if (next.kind === 'csound') {
            handle.updateParams({
              presetId: next.presetId,
              orc: next.orc,
              k1: next.k1,
              k2: next.k2,
              k3: next.k3,
              k4: next.k4,
            });
          }
        },
      };
    }
    if (patch.kind === 'modal' || patch.kind === 'waveguide' || patch.kind === 'granular') {
      const toneCtx =
        typeof (tone as unknown as { getContext?: () => unknown }).getContext === 'function'
          ? (tone as unknown as { getContext: () => unknown }).getContext()
          : undefined;
      const initialParams =
        patch.kind === 'modal'
          ? {
              ratios: patch.ratios,
              decaySec: patch.decaySec,
              damping: patch.damping,
              strikeHardness: patch.strikeHardness,
              inharmonicity: patch.inharmonicity,
              exciter: patch.exciter,
              noiseTone: patch.noiseTone,
              attackSec: patch.attackSec,
              bodyResonance: patch.bodyResonance,
            }
          : patch.kind === 'waveguide'
            ? {
                pluckPosition: patch.pluckPosition,
                damping: patch.damping,
                brightness: patch.brightness,
                exciter: patch.exciter,
                stiffness: patch.stiffness,
              }
            : {
                position: patch.position,
                grainSizeMs: patch.grainSizeMs,
                density: patch.density,
                scatter: patch.scatter,
                spray: patch.spray,
                reverse: patch.reverse,
              };
      const handle = createWorkletSynthVoice({
        kind: patch.kind,
        context: toneCtx,
        destination,
        initialParams,
        tailSeconds: patch.kind === 'modal' ? Math.min(4, patch.decaySec) : 1.8,
        onError: (kind, detail) => {
          recordAudioTelemetryEvent('playback-error', `Worklet synth "${kind}" failed`, detail);
        },
      });
      let loadedSampleId: string | undefined;
      const syncGranularSample = (sampleId: string | undefined) => {
        if (!sampleId || sampleId === loadedSampleId) {
          return;
        }
        const buf = getGranularBuffer(sampleId);
        if (buf) {
          handle.postBuffer(buf.left, buf.right, buf.sampleRate);
          loadedSampleId = sampleId;
        }
      };
      if (patch.kind === 'granular') {
        syncGranularSample(patch.sampleId);
      }
      return {
        ready: handle.ready,
        tailSeconds: handle.tailSeconds,
        triggerAttackRelease: (freq, dur, time, vel) =>
          handle.triggerAttackRelease(freq, dur, time, vel),
        noteOn: (id, hz, vel, time) => handle.noteOn(id, hz, vel, time),
        noteOff: (id, time) => handle.noteOff(id, time),
        glideVoice: (id, hz, glideSec) => handle.glide(id, hz, glideSec),
        releaseAll: () => handle.releaseAll(),
        cancelFuture: (now) => handle.cancelFuture(now),
        dispose: () => handle.dispose(),
        updatePatch: (nextRaw) => {
          const next = clampSynthPatch(nextRaw);
          if (next.kind === 'modal' && patch.kind === 'modal') {
            handle.updateParams({
              ratios: next.ratios,
              decaySec: next.decaySec,
              damping: next.damping,
              strikeHardness: next.strikeHardness,
              inharmonicity: next.inharmonicity,
              exciter: next.exciter,
              noiseTone: next.noiseTone,
              attackSec: next.attackSec,
              bodyResonance: next.bodyResonance,
            });
          } else if (next.kind === 'waveguide' && patch.kind === 'waveguide') {
            handle.updateParams({
              pluckPosition: next.pluckPosition,
              damping: next.damping,
              brightness: next.brightness,
              exciter: next.exciter,
              stiffness: next.stiffness,
            });
          } else if (next.kind === 'granular' && patch.kind === 'granular') {
            syncGranularSample(next.sampleId);
            handle.updateParams({
              position: next.position,
              grainSizeMs: next.grainSizeMs,
              density: next.density,
              scatter: next.scatter,
              spray: next.spray,
              reverse: next.reverse,
            });
          }
        },
      };
    }
    if (patch.kind === 'fm' && t.FMSynth) {
      const poly = new tone.PolySynth(
        t.FMSynth as never,
        {
          harmonicity: patch.harmonicity,
          modulationIndex: patch.modulationIndex,
          oscillator: { type: patch.carrierType },
          modulation: { type: patch.modulatorType },
          envelope: patch.envelope,
        } as never
      ).connect(destination) as PolySynth & { set?: (options: unknown) => void };
      return wrapPolyVoice(poly, (nextRaw) => {
        const next = clampSynthPatch(nextRaw);
        if (next.kind === 'fm') {
          try {
            poly.set?.({
              harmonicity: next.harmonicity,
              modulationIndex: next.modulationIndex,
              oscillator: { type: next.carrierType },
              modulation: { type: next.modulatorType },
              envelope: next.envelope,
            });
          } catch {
            // Isolate live patch update errors from UI.
          }
        }
      });
    }
    if (patch.kind === 'am' && t.AMSynth) {
      const poly = new tone.PolySynth(
        t.AMSynth as never,
        {
          harmonicity: patch.harmonicity,
          oscillator: { type: patch.carrierType },
          modulation: { type: patch.modulatorType },
          envelope: patch.envelope,
        } as never
      ).connect(destination) as PolySynth & { set?: (options: unknown) => void };
      return wrapPolyVoice(poly, (nextRaw) => {
        const next = clampSynthPatch(nextRaw);
        if (next.kind === 'am') {
          try {
            poly.set?.({
              harmonicity: next.harmonicity,
              oscillator: { type: next.carrierType },
              modulation: { type: next.modulatorType },
              envelope: next.envelope,
            });
          } catch {
            // Isolate live patch update errors from UI.
          }
        }
      });
    }
    if (patch.kind === 'pluck' && t.PluckSynth) {
      const pluck = new (t.PluckSynth as new (opts: unknown) => Voice & {
        attackNoise: number;
        dampening: number;
        resonance: number;
        connect(dest: unknown): unknown;
        triggerAttack(freq: number, time?: number): void;
      })({
        attackNoise: patch.attackNoise,
        dampening: patch.dampeningHz,
        resonance: patch.resonance,
      });
      pluck.connect(destination);
      return {
        triggerAttackRelease: (frequency, _duration, time) => {
          if (typeof pluck.triggerAttack === 'function') {
            pluck.triggerAttack(frequency, time);
          }
        },
        releaseAll: () => undefined,
        dispose: () => pluck.dispose(),
        updatePatch: (nextRaw) => {
          const next = clampSynthPatch(nextRaw);
          if (next.kind === 'pluck') {
            try {
              pluck.attackNoise = next.attackNoise;
              pluck.dampening = next.dampeningHz;
              pluck.resonance = next.resonance;
            } catch {
              // Isolate live patch update errors from UI.
            }
          }
        },
      };
    }
    if (patch.kind === 'additive') {
      const poly = new tone.PolySynth(tone.Synth, {
        oscillator: { type: 'custom', partials: patch.partials } as never,
        envelope: patch.envelope,
      }).connect(destination) as PolySynth & { set?: (options: unknown) => void };
      return wrapPolyVoice(poly, (nextRaw) => {
        const next = clampSynthPatch(nextRaw);
        if (next.kind === 'additive') {
          try {
            poly.set?.({
              oscillator: { type: 'custom', partials: next.partials },
              envelope: next.envelope,
            });
          } catch {
            // Isolate live patch update errors from UI.
          }
        }
      });
    }
    if (patch.kind === 'subtractive') {
      const filterCtor = t.Filter as
        | (new (opts: unknown) => {
            frequency?: unknown;
            Q?: unknown;
            type?: string;
            connect(dest: unknown): unknown;
            dispose(): void;
          })
        | undefined;
      const filterNode = filterCtor
        ? new filterCtor({
            frequency: patch.filterCutoffHz,
            Q: patch.filterQ,
            type: patch.filterType,
          })
        : undefined;
      const poly = new tone.PolySynth(tone.Synth, {
        oscillator: { type: patch.oscillator },
        envelope: patch.envelope,
      }) as unknown as PolySynth & { set?: (options: unknown) => void };
      if (filterNode) {
        poly.connect(filterNode as never);
        filterNode.connect(destination);
      } else {
        poly.connect(destination);
      }
      let currentSubLevel = Math.max(0, Math.min(1, patch.subLevel));
      let subPoly: (PolySynth & { set?: (options: unknown) => void }) | undefined;
      let subGain: Gain | undefined;
      const ensureSubOsc = (env: SynthPatch & { kind: 'subtractive' }) => {
        if (subPoly || currentSubLevel <= 0.001) {
          return;
        }
        subGain = new tone.Gain(currentSubLevel);
        subPoly = new tone.PolySynth(tone.Synth, {
          oscillator: { type: 'sine' },
          envelope: env.envelope,
        }) as unknown as PolySynth & { set?: (options: unknown) => void };
        subPoly.connect(subGain as never);
        subGain.connect((filterNode ?? destination) as never);
      };
      ensureSubOsc(patch);
      const polyLike = poly as unknown as {
        triggerRelease?: (notes: number, time?: number) => unknown;
      };
      return {
        triggerAttackRelease: (freq, dur, time, vel) => {
          poly.triggerAttackRelease(freq, dur, time, vel);
          if (subPoly && currentSubLevel > 0.001) {
            subPoly.triggerAttackRelease(freq * 0.5, dur, time, vel);
          }
        },
        releaseAll: (time) => {
          poly.releaseAll(time);
          subPoly?.releaseAll(time);
        },
        ...(typeof polyLike.triggerRelease === 'function'
          ? {
              releaseNote: (hz, time) => {
                polyLike.triggerRelease?.(hz, time);
                const subLike = subPoly as unknown as {
                  triggerRelease?: (notes: number, time?: number) => unknown;
                };
                subLike?.triggerRelease?.(hz * 0.5, time);
              },
            }
          : {}),
        cancelFuture: (now) => {
          cancelPolySynthActiveEnvelopes(poly, now);
          if (subPoly) {
            cancelPolySynthActiveEnvelopes(subPoly, now);
          }
        },
        dispose: () => {
          poly.dispose();
          subPoly?.dispose();
          subGain?.dispose();
          filterNode?.dispose();
        },
        updatePatch: (nextRaw) => {
          const next = clampSynthPatch(nextRaw);
          if (next.kind !== 'subtractive') {
            return;
          }
          currentSubLevel = Math.max(0, Math.min(1, next.subLevel));
          ensureSubOsc(next);
          if (subGain) {
            safeRampParam(subGain.gain, currentSubLevel, { rampSeconds: 0.01 });
          }
          try {
            poly.set?.({
              detune: next.detuneCents,
              oscillator: { type: next.oscillator },
              envelope: next.envelope,
            });
            subPoly?.set?.({ envelope: next.envelope });
          } catch {
            // Isolate live patch update errors from UI.
          }
          if (filterNode) {
            safeApplyFilterUpdate(filterNode, next.filterCutoffHz, next.filterQ, next.filterType);
          }
        },
      };
    }
  } catch {
    // Fallback to default PolySynth when minimal test fakes omit specialized Tone synths.
  }
  return wrapPolyVoice(
    new tone.PolySynth(tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.008, decay: 0.01, sustain: 0.9, release: 0.01 },
    }).connect(destination) as PolySynth
  );
}
