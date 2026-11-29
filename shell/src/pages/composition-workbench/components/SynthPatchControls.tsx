import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import {
  listLoadedSoundfonts,
  soundfontVoiceId,
  subscribeSoundfontLibrary,
} from '../../../lib/audio';
import { ScrubNumber, Select } from '../../../ui';
import type { SynthPatch } from '../audio/audioSchema';
import type { AudioEngine, InstrumentId, StaticInstrumentId } from '../audio/types';

export const SYNTH_KIND_OPTIONS = [
  { value: 'preset', label: 'Preset (soundfont/wave)' },
  { value: 'subtractive', label: 'Subtractive (Filter)' },
  { value: 'fm', label: 'FM Synth (JI ratios)' },
  { value: 'am', label: 'AM Synth' },
  { value: 'pluck', label: 'Pluck (Karplus)' },
  { value: 'additive', label: 'Additive (Partials)' },
  { value: 'sampler', label: 'Sampler' },
];

export const COMPACT_SYNTH_KIND_OPTIONS = [
  { value: 'preset', label: 'Preset' },
  { value: 'subtractive', label: 'Subtractive' },
  { value: 'fm', label: 'FM (JI)' },
  { value: 'am', label: 'AM Synth' },
  { value: 'pluck', label: 'Pluck' },
  { value: 'additive', label: 'Additive' },
  { value: 'sampler', label: 'Sampler' },
];

export const PRESET_INSTRUMENT_OPTIONS: { value: StaticInstrumentId; label: string }[] = [
  { value: 'sound.tone', label: 'Tone' },
  { value: 'sound.pluck', label: 'Pluck' },
  { value: 'sound.woodblock', label: 'Woodblock' },
  { value: 'sound.drum', label: 'Drum' },
  { value: 'gm.piano', label: 'GM Piano' },
  { value: 'gm.harp', label: 'GM Harp' },
  { value: 'gm.marimba', label: 'GM Marimba' },
  { value: 'gm.flute', label: 'GM Flute' },
];

export function defaultPatchForKind(kind: SynthPatch['kind']): SynthPatch {
  const envelope = { attack: 0.015, decay: 0.18, sustain: 0.65, release: 0.35 };
  switch (kind) {
    case 'preset':
      return { kind: 'preset', instrumentId: 'sound.tone' };
    case 'subtractive':
      return {
        kind: 'subtractive',
        oscillator: 'sawtooth',
        detuneCents: 0,
        subLevel: 0.25,
        filterCutoffHz: 2400,
        filterQ: 1.5,
        filterType: 'lowpass',
        envelope,
      };
    case 'fm':
      return {
        kind: 'fm',
        harmonicity: 1.5,
        modulationIndex: 4,
        carrierType: 'sine',
        modulatorType: 'triangle',
        envelope,
      };
    case 'am':
      return {
        kind: 'am',
        harmonicity: 2,
        carrierType: 'sine',
        modulatorType: 'sine',
        envelope,
      };
    case 'pluck':
      return {
        kind: 'pluck',
        attackNoise: 1,
        dampeningHz: 4200,
        resonance: 0.9,
      };
    case 'additive':
      return {
        kind: 'additive',
        partials: [1, 0.5, 0.25, 0.125],
        envelope,
      };
    case 'sampler':
      return {
        kind: 'sampler',
        sampleUrls: {},
        envelope,
      };
  }
}

/**
 * Shared track synthesizer patch editor used identically by `ChannelStripInspector` (Properties panel)
 * and `DeviceChainPanel` (dock chain) with live `onPreview` and functional patch updates.
 */
export function SynthPatchControls({
  busId,
  patch,
  disabled,
  engine,
  compact = false,
  coalescePrefix,
  renderRow,
  onCommitPatch,
}: {
  busId: string;
  patch: SynthPatch;
  disabled: boolean;
  engine?: AudioEngine | null;
  compact?: boolean;
  coalescePrefix: string;
  renderRow: (label: string, control: ReactNode) => ReactNode;
  onCommitPatch: (updater: (current: SynthPatch) => SynthPatch, coalesceKey?: string) => void;
}) {
  const prefix = compact ? 'Chain ' : '';
  const fmtHz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${Math.round(v)} Hz`);
  const sfVersion = useSyncExternalStore(
    subscribeSoundfontLibrary,
    () =>
      listLoadedSoundfonts()
        .map((sf) => sf.id)
        .join('|'),
    () => ''
  );
  const presetOptions = useMemo(() => {
    void sfVersion;
    const loaded = listLoadedSoundfonts();
    if (loaded.length === 0) {
      return PRESET_INSTRUMENT_OPTIONS;
    }
    const sfOptions = loaded.flatMap((sf) =>
      sf.presets.map((preset) => ({
        value: soundfontVoiceId(sf.id, preset),
        label: `SF2: ${preset.name} (${sf.fileName})`,
      }))
    );
    return [...PRESET_INSTRUMENT_OPTIONS, ...sfOptions];
  }, [sfVersion]);

  return (
    <>
      {renderRow(
        'Engine',
        <Select
          aria-label={compact ? 'Chain synth engine' : 'Synth engine'}
          size="xs"
          allowDeselect={false}
          disabled={disabled}
          data={compact ? COMPACT_SYNTH_KIND_OPTIONS : SYNTH_KIND_OPTIONS}
          value={patch.kind}
          onChange={(value) => {
            if (value) {
              const nextPatch = defaultPatchForKind(value as SynthPatch['kind']);
              onCommitPatch(() => nextPatch);
            }
          }}
        />
      )}

      {patch.kind === 'preset' &&
        renderRow(
          'Preset',
          <Select
            aria-label={compact ? 'Chain synth preset' : 'Synth preset'}
            size="xs"
            allowDeselect={false}
            disabled={disabled}
            data={presetOptions}
            value={patch.instrumentId}
            onChange={(value) => {
              if (value) {
                onCommitPatch(() => ({
                  kind: 'preset',
                  instrumentId: value as InstrumentId,
                }));
              }
            }}
          />
        )}

      {patch.kind === 'subtractive' && (
        <>
          {renderRow(
            'Cutoff',
            <ScrubNumber
              aria-label={compact ? 'Chain cutoff Hz' : 'Filter cutoff Hz'}
              value={patch.filterCutoffHz}
              range={[40, 18000]}
              step={50}
              defaultValue={2400}
              scale="log"
              format={fmtHz}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, filterCutoffHz: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'subtractive'
                      ? { ...cur, filterCutoffHz: value }
                      : { ...patch, filterCutoffHz: value },
                  `${coalescePrefix}:cutoff`
                )
              }
            />
          )}
          {renderRow(
            'Resonance',
            <ScrubNumber
              aria-label={compact ? 'Chain filter Q' : 'Filter Q'}
              value={patch.filterQ}
              range={[0.1, 18]}
              step={0.1}
              defaultValue={1.5}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, filterQ: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'subtractive'
                      ? { ...cur, filterQ: value }
                      : { ...patch, filterQ: value },
                  `${coalescePrefix}:q`
                )
              }
            />
          )}
          {renderRow(
            'Sub Level',
            <ScrubNumber
              aria-label={`${prefix}Sub oscillator level`}
              value={patch.subLevel}
              range={[0, 1]}
              step={0.05}
              defaultValue={0.25}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, subLevel: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'subtractive'
                      ? { ...cur, subLevel: value }
                      : { ...patch, subLevel: value },
                  `${coalescePrefix}:sub`
                )
              }
            />
          )}
        </>
      )}

      {(patch.kind === 'fm' || patch.kind === 'am') &&
        renderRow(
          'Harmonicity',
          <ScrubNumber
            aria-label={`${prefix}Harmonicity`}
            value={patch.harmonicity}
            range={[0.25, 16]}
            step={0.05}
            defaultValue={1.5}
            disabled={disabled}
            onPreview={
              engine
                ? (value) =>
                    engine.configureChannel?.(busId, {
                      synthPatch: { ...patch, harmonicity: value },
                    })
                : undefined
            }
            onChange={(value) =>
              onCommitPatch(
                (cur) =>
                  cur.kind === 'fm' || cur.kind === 'am'
                    ? { ...cur, harmonicity: value }
                    : { ...patch, harmonicity: value },
                `${coalescePrefix}:harm`
              )
            }
          />
        )}

      {patch.kind === 'fm' &&
        renderRow(
          'Mod Index',
          <ScrubNumber
            aria-label={compact ? 'Chain mod index' : 'Modulation index'}
            value={patch.modulationIndex}
            range={[0, 40]}
            step={0.25}
            defaultValue={4}
            disabled={disabled}
            onPreview={
              engine
                ? (value) =>
                    engine.configureChannel?.(busId, {
                      synthPatch: { ...patch, modulationIndex: value },
                    })
                : undefined
            }
            onChange={(value) =>
              onCommitPatch(
                (cur) =>
                  cur.kind === 'fm'
                    ? { ...cur, modulationIndex: value }
                    : { ...patch, modulationIndex: value },
                `${coalescePrefix}:mod`
              )
            }
          />
        )}

      {patch.kind === 'pluck' &&
        renderRow(
          'Damping',
          <ScrubNumber
            aria-label={compact ? 'Chain pluck damping' : 'Pluck damping Hz'}
            value={patch.dampeningHz}
            range={[200, 12000]}
            step={100}
            defaultValue={4200}
            scale="log"
            format={fmtHz}
            disabled={disabled}
            onPreview={
              engine
                ? (value) =>
                    engine.configureChannel?.(busId, {
                      synthPatch: { ...patch, dampeningHz: value },
                    })
                : undefined
            }
            onChange={(value) =>
              onCommitPatch(
                (cur) =>
                  cur.kind === 'pluck'
                    ? { ...cur, dampeningHz: value }
                    : { ...patch, dampeningHz: value },
                `${coalescePrefix}:damp`
              )
            }
          />
        )}
    </>
  );
}
