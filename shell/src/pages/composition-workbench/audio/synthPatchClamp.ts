import { clampAudioNumber, safeRampParam } from '../../../lib/audio/safeParam';
import type { AdsrEnvelope, SynthPatch } from './audioSchema';

function clampEnvelope(env: AdsrEnvelope): AdsrEnvelope {
  return {
    attack: clampAudioNumber(env.attack, 0.001, 10, 0.015),
    decay: clampAudioNumber(env.decay, 0.001, 10, 0.18),
    sustain: clampAudioNumber(env.sustain, 0, 1, 0.65),
    release: clampAudioNumber(env.release, 0.001, 10, 0.35),
  };
}

/**
 * Clamps all numeric fields of a `SynthPatch` into safe WebAudio/Tone.js bounds (`W-102`).
 */
export function clampSynthPatch(patch: SynthPatch): SynthPatch {
  switch (patch.kind) {
    case 'preset':
    case 'sampler':
      return patch;
    case 'subtractive':
      return {
        ...patch,
        detuneCents: clampAudioNumber(patch.detuneCents, -2400, 2400, 0),
        subLevel: clampAudioNumber(patch.subLevel, 0, 1, 0),
        filterCutoffHz: clampAudioNumber(patch.filterCutoffHz, 20, 20000, 2400),
        filterQ: clampAudioNumber(patch.filterQ, 0.1, 18, 1.5),
        envelope: clampEnvelope(patch.envelope),
      };
    case 'fm':
      return {
        ...patch,
        harmonicity: clampAudioNumber(patch.harmonicity, 0.05, 32, 1.5),
        modulationIndex: clampAudioNumber(patch.modulationIndex, 0, 100, 4),
        envelope: clampEnvelope(patch.envelope),
      };
    case 'am':
      return {
        ...patch,
        harmonicity: clampAudioNumber(patch.harmonicity, 0.05, 32, 2),
        envelope: clampEnvelope(patch.envelope),
      };
    case 'pluck':
      return {
        ...patch,
        attackNoise: clampAudioNumber(patch.attackNoise, 0.1, 20, 1),
        dampeningHz: clampAudioNumber(patch.dampeningHz, 100, 18000, 4200),
        resonance: clampAudioNumber(patch.resonance, 0, 0.99, 0.9),
      };
    case 'additive':
      return {
        ...patch,
        partials: patch.partials.map((p) => clampAudioNumber(p, 0, 1, 0)),
        envelope: clampEnvelope(patch.envelope),
      };
  }
}

export function safeApplyFilterUpdate(
  filterNode: { frequency?: unknown; Q?: unknown; type?: string },
  cutoffHz: number,
  q: number,
  filterType: 'lowpass' | 'bandpass' | 'highpass'
): void {
  try {
    filterNode.type = filterType;
    safeRampParam(filterNode.frequency, cutoffHz, {
      min: 20,
      max: 20000,
      fallback: 2400,
      rampSeconds: 0.008,
    });
    safeRampParam(filterNode.Q, q, {
      min: 0.1,
      max: 18,
      fallback: 1.5,
      rampSeconds: 0.008,
    });
  } catch {
    // Isolate live Tone.Filter update errors from UI.
  }
}
