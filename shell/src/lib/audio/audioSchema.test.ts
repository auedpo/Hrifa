import { describe, expect, it } from 'vitest';
import {
  GAIN_DB_MAX,
  GAIN_DB_MIN,
  MAX_LINEAR_GAIN,
  createDefaultSubtractivePatch,
  createInsertFxSlot,
  dbToLinearGain,
  formatGainDb,
  linearGainToDb,
  validateGainDb,
  validateInsertFxList,
  validatePan,
  validateSendList,
  validateSynthPatch,
} from './audioSchema';
import { getCsoundPreset } from './csoundPresets';
import { INSERT_FX_TYPES, getInsertFxDescriptor } from './insertFxRegistry';

describe('audioSchema & insertFxRegistry', () => {
  it('converts dB (-60..+6 and null/-∞) to linear gain and formats readouts', () => {
    expect(dbToLinearGain(null)).toBe(0);
    expect(dbToLinearGain(GAIN_DB_MIN)).toBe(0);
    expect(dbToLinearGain(0)).toBeCloseTo(1, 6);
    expect(dbToLinearGain(GAIN_DB_MAX)).toBeCloseTo(MAX_LINEAR_GAIN, 6);
    expect(MAX_LINEAR_GAIN).toBeCloseTo(1.99526, 4);

    expect(linearGainToDb(0)).toBeNull();
    expect(linearGainToDb(1)).toBeCloseTo(0, 6);
    expect(linearGainToDb(MAX_LINEAR_GAIN)).toBeCloseTo(6, 5);

    expect(formatGainDb(null)).toBe('-∞ dB');
    expect(formatGainDb(-60)).toBe('-∞ dB');
    expect(formatGainDb(0)).toBe('0.00 dB');
    expect(formatGainDb(3.5)).toBe('+3.50 dB');
    expect(formatGainDb(-12.3)).toBe('-12.30 dB');
  });

  it('provides pure backend-agnostic descriptors and default slots for all Tone and worklet inserts', () => {
    expect(INSERT_FX_TYPES).toHaveLength(18);
    const workletTypes = INSERT_FX_TYPES.filter(
      (type) => getInsertFxDescriptor(type).backend === 'worklet'
    );
    expect(workletTypes).toHaveLength(8);
    for (const type of INSERT_FX_TYPES) {
      const desc = getInsertFxDescriptor(type);
      expect(['tone', 'worklet']).toContain(desc.backend);
      expect(desc.params.length).toBeGreaterThan(0);
      const slot = createInsertFxSlot(`slot-${type}`, type);
      expect(validateInsertFxList([slot])).toBeNull();
      // JSON round-trip preserves flat numeric params with zero backend-specific fields
      const parsed = JSON.parse(JSON.stringify(slot));
      expect(parsed).toEqual(slot);
    }
  });

  it('validates SynthPatch, InsertFxSlot, SendConfig, gainDb, and pan', () => {
    expect(validateGainDb(null)).toBeNull();
    expect(validateGainDb(0)).toBeNull();
    expect(validateGainDb(6)).toBeNull();
    expect(validateGainDb(7)).not.toBeNull();
    expect(validatePan(-1)).toBeNull();
    expect(validatePan(1.5)).not.toBeNull();

    expect(
      validateSynthPatch({
        kind: 'fm',
        harmonicity: 3 / 2,
        modulationIndex: 4,
        carrierType: 'sine',
        modulatorType: 'triangle',
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.6, release: 0.3 },
      })
    ).toBeNull();
    expect(validateSynthPatch({ kind: 'unknown' })).not.toBeNull();

    expect(
      validateSendList([{ id: 's1', targetBusId: 'reverb', gainDb: null, preFader: false }])
    ).toBeNull();
    expect(validateSendList([{ id: 's1', targetBusId: 'reverb', gainDb: 12 }])).not.toBeNull();
  });

  it('provides curated zero-detune/vibrato microtonal defaults', () => {
    const first = createDefaultSubtractivePatch();
    const second = createDefaultSubtractivePatch();
    expect(validateSynthPatch(first)).toBeNull();
    expect(first.detuneCents).toBe(0);
    expect(first).not.toBe(second);
    expect(first.envelope).not.toBe(second.envelope);
    expect(getCsoundPreset('wgbow-string').defaultK[2]).toBe(0);
    expect(getCsoundPreset('ladder-pad').defaultK[2]).toBe(0);
  });
});
