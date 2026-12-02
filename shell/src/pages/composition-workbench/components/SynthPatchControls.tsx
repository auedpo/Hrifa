import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  DEFAULT_CSOUND_PRESET_ID,
  getCsoundPreset,
  listLoadedSoundfonts,
  loadSoundfontData,
  loadSoundfontFile,
  soundfontVoiceId,
  subscribeSoundfontLibrary,
  unloadSoundfont,
} from '../../../lib/audio';
import { Button, ScrubNumber, Select } from '../../../ui';
import type { SynthPatch } from '../audio/audioSchema';
import { beginAudioLoad, recordAudioTelemetryEvent } from '../audio/audioTelemetryStore';
import type { AudioEngine, InstrumentId, StaticInstrumentId } from '../audio/types';
import { MODAL_RATIO_PRESETS, WorkletSynthPatchControls } from './WorkletSynthPatchControls';

let attemptedLocalSoundfontAutoload = false;

async function tryAutoloadLocalSoundfont(): Promise<void> {
  if (attemptedLocalSoundfontAutoload || !import.meta.env.DEV || typeof fetch !== 'function') {
    return;
  }
  attemptedLocalSoundfontAutoload = true;
  if (listLoadedSoundfonts().length > 0) {
    return;
  }
  const base = `${import.meta.env.BASE_URL}local-soundfonts/`;
  try {
    const listing = await fetch(`${base}index.json`);
    if (!listing.ok || !listing.headers.get('content-type')?.includes('json')) {
      return;
    }
    const { files, preferred } = (await listing.json()) as {
      files: { name: string }[];
      preferred: string | null;
    };
    const chosen =
      files.find((f) => f.name === preferred) ?? (files.length === 1 ? files[0] : null);
    if (!chosen) {
      return;
    }
    const res = await fetch(`${base}${encodeURIComponent(chosen.name)}`);
    if (!res.ok) {
      return;
    }
    await loadSoundfontData(chosen.name, new Uint8Array(await res.arrayBuffer()));
  } catch {
    // Dev-only convenience; ignore when no local-soundfonts folder exists.
  }
}

export const SYNTH_KIND_OPTIONS = [
  { value: 'preset', label: 'Preset (soundfont/wave)' },
  { value: 'subtractive', label: 'Subtractive (Filter)' },
  { value: 'fm', label: 'FM Synth (JI ratios)' },
  { value: 'am', label: 'AM Synth' },
  { value: 'pluck', label: 'Pluck (Karplus)' },
  { value: 'modal', label: 'Modal Bank (JI Worklet)' },
  { value: 'waveguide', label: 'Waveguide (String Worklet)' },
  { value: 'granular', label: 'Granular Cloud (Worklet)' },
  { value: 'csound', label: 'Csound (.orc WASM)' },
  { value: 'additive', label: 'Additive (Partials)' },
  { value: 'sampler', label: 'Sampler' },
];

export const COMPACT_SYNTH_KIND_OPTIONS = [
  { value: 'preset', label: 'Preset' },
  { value: 'subtractive', label: 'Subtractive' },
  { value: 'fm', label: 'FM (JI)' },
  { value: 'am', label: 'AM Synth' },
  { value: 'pluck', label: 'Pluck' },
  { value: 'modal', label: 'Modal (JI)' },
  { value: 'waveguide', label: 'Waveguide' },
  { value: 'granular', label: 'Granular' },
  { value: 'csound', label: 'Csound' },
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
    case 'modal':
      return {
        kind: 'modal',
        ratios: [...MODAL_RATIO_PRESETS.jiBell.ratios],
        decaySec: 1.8,
        damping: 0.45,
        strikeHardness: 0.6,
        inharmonicity: 0,
        exciter: 'mallet',
        noiseTone: 0.55,
        attackSec: 0.12,
        bodyResonance: 0.25,
      };
    case 'waveguide':
      return {
        kind: 'waveguide',
        pluckPosition: 0.22,
        damping: 0.35,
        brightness: 0.65,
        exciter: 'pluck',
        stiffness: 0.15,
      };
    case 'granular':
      return {
        kind: 'granular',
        position: 0.35,
        grainSizeMs: 95,
        density: 16,
        scatter: 0.18,
        spray: 0.6,
        reverse: 0.15,
      };
    case 'csound': {
      const preset = getCsoundPreset(DEFAULT_CSOUND_PRESET_ID);
      return {
        kind: 'csound',
        presetId: preset.id,
        k1: preset.defaultK[0],
        k2: preset.defaultK[1],
        k3: preset.defaultK[2],
        k4: preset.defaultK[3],
      };
    }
  }
}

/** The Engine select's shown text is controlled from the patch, so its own search changes are dropped. */
const ignoreSearchChange = () => {};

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
  const kindOptions = compact ? COMPACT_SYNTH_KIND_OPTIONS : SYNTH_KIND_OPTIONS;
  const fmtHz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${Math.round(v)} Hz`);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [sfLoading, setSfLoading] = useState(false);
  const [sfError, setSfError] = useState<string | null>(null);

  useEffect(() => {
    if (patch.kind === 'preset') {
      void tryAutoloadLocalSoundfont();
    }
  }, [patch.kind]);

  const sfVersion = useSyncExternalStore(
    subscribeSoundfontLibrary,
    () =>
      listLoadedSoundfonts()
        .map((sf) => sf.id)
        .join('|'),
    () => ''
  );
  const loadedSoundfonts = useMemo(() => {
    void sfVersion;
    return listLoadedSoundfonts();
  }, [sfVersion]);

  const presetOptions = useMemo(() => {
    if (loadedSoundfonts.length === 0) {
      return PRESET_INSTRUMENT_OPTIONS;
    }
    const sfOptions = loadedSoundfonts.flatMap((sf) =>
      sf.presets.map((preset) => ({
        value: soundfontVoiceId(sf.id, preset),
        label: `SF2: ${preset.name} (${sf.fileName})`,
      }))
    );
    return [...PRESET_INSTRUMENT_OPTIONS, ...sfOptions];
  }, [loadedSoundfonts]);

  const handleSoundfontPicked = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    setSfLoading(true);
    setSfError(null);
    const finishLoad = beginAudioLoad(`sf2-open:${file.name}`, `Loading ${file.name}…`, null);
    try {
      const info = await loadSoundfontFile(file);
      const firstPreset = info.presets[0];
      if (firstPreset) {
        const nextId = soundfontVoiceId(info.id, firstPreset);
        onCommitPatch(() => ({ kind: 'preset', instrumentId: nextId }));
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      setSfError(detail);
      recordAudioTelemetryEvent('load-error', `Failed to load SoundFont ${file.name}`, detail);
    } finally {
      finishLoad();
      setSfLoading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return (
    <>
      {renderRow(
        'Engine',
        <Select
          aria-label={compact ? 'Chain synth engine' : 'Synth engine'}
          size="xs"
          allowDeselect={false}
          disabled={disabled}
          data={kindOptions}
          value={patch.kind}
          // The shown text is controlled: Mantine's Select otherwise copies the new label into its own state
          // in an effect after every value change, a second commit of the whole Synth section (M4d row 1).
          searchValue={kindOptions.find((option) => option.value === patch.kind)?.label ?? ''}
          onSearchChange={ignoreSearchChange}
          onChange={(value) => {
            if (value) {
              const nextPatch = defaultPatchForKind(value as SynthPatch['kind']);
              onCommitPatch(() => nextPatch);
            }
          }}
        />
      )}

      {patch.kind === 'preset' && (
        <>
          {renderRow(
            'Preset',
            <Select
              aria-label={compact ? 'Chain synth preset' : 'Synth preset'}
              size="xs"
              searchable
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
          {renderRow(
            'SoundFont',
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".sf2,.sf3,.dls"
                aria-label={compact ? 'Chain load SoundFont file' : 'Load SoundFont file'}
                style={{ display: 'none' }}
                onChange={(event) => {
                  void handleSoundfontPicked(event.target.files?.[0]);
                }}
              />
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <Button
                  size="xs"
                  variant="default"
                  disabled={disabled || sfLoading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {sfLoading ? 'Loading .sf2…' : 'Load .sf2…'}
                </Button>
                {loadedSoundfonts.length > 0 && (
                  <Button
                    size="xs"
                    variant="subtle"
                    disabled={disabled}
                    onClick={() => {
                      const last = loadedSoundfonts[loadedSoundfonts.length - 1];
                      if (last) {
                        unloadSoundfont(last.id);
                      }
                    }}
                  >
                    Unload ({loadedSoundfonts[loadedSoundfonts.length - 1]?.fileName})
                  </Button>
                )}
              </div>
              {sfError && (
                <span role="alert" style={{ color: 'var(--mark-red)' }}>
                  {sfError}
                </span>
              )}
            </div>
          )}
        </>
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

      {(patch.kind === 'modal' ||
        patch.kind === 'waveguide' ||
        patch.kind === 'granular' ||
        patch.kind === 'csound') && (
        <WorkletSynthPatchControls
          busId={busId}
          patch={patch}
          disabled={disabled}
          engine={engine}
          prefix={prefix}
          coalescePrefix={coalescePrefix}
          renderRow={renderRow}
          onCommitPatch={onCommitPatch}
        />
      )}
    </>
  );
}
