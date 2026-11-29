import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  getSharedAudioContext,
  listGranularBuffers,
  listLoadedSoundfonts,
  loadGranularAudioFile,
  loadSoundfontData,
  loadSoundfontFile,
  soundfontVoiceId,
  subscribeGranularBuffers,
  subscribeSoundfontLibrary,
  unloadSoundfont,
} from '../../../lib/audio';
import { Button, ScrubNumber, Select } from '../../../ui';
import type { SynthPatch } from '../audio/audioSchema';
import { beginAudioLoad, recordAudioTelemetryEvent } from '../audio/audioTelemetryStore';
import type { AudioEngine, InstrumentId, StaticInstrumentId } from '../audio/types';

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
  { value: 'additive', label: 'Additive' },
  { value: 'sampler', label: 'Sampler' },
];

const MODAL_RATIO_PRESETS: Record<string, { label: string; ratios: number[] }> = {
  jiBell: { label: 'JI 7-Limit Bell', ratios: [1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5.25] },
  harmonic: { label: 'Harmonic Series', ratios: [1, 2, 3, 4, 5, 6, 7, 8] },
  gamelan: { label: 'Gamelan Bronze', ratios: [1, 1.414, 2.02, 2.83, 3.65, 4.48, 5.32] },
  marimba: { label: 'Marimba Bar', ratios: [1, 4, 9.2, 15.8] },
};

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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const granularFileRef = useRef<HTMLInputElement | null>(null);
  const [sfLoading, setSfLoading] = useState(false);
  const [sfError, setSfError] = useState<string | null>(null);
  const [granLoading, setGranLoading] = useState(false);

  const granVersion = useSyncExternalStore(
    subscribeGranularBuffers,
    () =>
      listGranularBuffers()
        .map((b) => b.id)
        .join('|'),
    () => ''
  );
  const loadedGranularBuffers = useMemo(() => {
    void granVersion;
    return listGranularBuffers();
  }, [granVersion]);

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

      {patch.kind === 'modal' && (
        <>
          {renderRow(
            'Spectrum',
            <Select
              aria-label={`${prefix}Modal spectrum`}
              size="xs"
              data={Object.entries(MODAL_RATIO_PRESETS).map(([value, entry]) => ({
                value,
                label: entry.label,
              }))}
              value={
                Object.entries(MODAL_RATIO_PRESETS).find(
                  ([, entry]) =>
                    entry.ratios.length === patch.ratios.length &&
                    entry.ratios.every((r, idx) => Math.abs(r - patch.ratios[idx]) < 1e-4)
                )?.[0] ?? 'jiBell'
              }
              disabled={disabled}
              onChange={(val) => {
                const chosen = val ? MODAL_RATIO_PRESETS[val] : undefined;
                if (!chosen) {
                  return;
                }
                const nextRatios = [...chosen.ratios];
                engine?.configureChannel?.(busId, {
                  synthPatch: { ...patch, ratios: nextRatios },
                });
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'modal'
                      ? { ...cur, ratios: nextRatios }
                      : { ...patch, ratios: nextRatios },
                  `${coalescePrefix}:modal-spectrum`
                );
              }}
            />
          )}
          {renderRow(
            'Decay',
            <ScrubNumber
              aria-label={`${prefix}Modal decay`}
              value={patch.decaySec}
              range={[0.1, 8]}
              step={0.1}
              defaultValue={1.8}
              format={(v) => `${v.toFixed(1)} s`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, decaySec: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'modal'
                      ? { ...cur, decaySec: value }
                      : { ...patch, decaySec: value },
                  `${coalescePrefix}:modal-decay`
                )
              }
            />
          )}
          {renderRow(
            'Damping',
            <ScrubNumber
              aria-label={`${prefix}Modal damping`}
              value={patch.damping}
              range={[0, 1]}
              step={0.02}
              defaultValue={0.45}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, damping: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'modal'
                      ? { ...cur, damping: value }
                      : { ...patch, damping: value },
                  `${coalescePrefix}:modal-damp`
                )
              }
            />
          )}
          {renderRow(
            'Hardness',
            <ScrubNumber
              aria-label={`${prefix}Strike hardness`}
              value={patch.strikeHardness}
              range={[0, 1]}
              step={0.02}
              defaultValue={0.6}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, strikeHardness: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'modal'
                      ? { ...cur, strikeHardness: value }
                      : { ...patch, strikeHardness: value },
                  `${coalescePrefix}:modal-hard`
                )
              }
            />
          )}
          {renderRow(
            'Stretch',
            <ScrubNumber
              aria-label={`${prefix}Modal inharmonicity`}
              value={patch.inharmonicity}
              range={[-0.2, 0.4]}
              step={0.01}
              defaultValue={0}
              format={(v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, inharmonicity: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'modal'
                      ? { ...cur, inharmonicity: value }
                      : { ...patch, inharmonicity: value },
                  `${coalescePrefix}:modal-stretch`
                )
              }
            />
          )}
        </>
      )}

      {patch.kind === 'waveguide' && (
        <>
          {renderRow(
            'Exciter',
            <Select
              aria-label={`${prefix}Waveguide exciter`}
              size="xs"
              data={[
                { value: 'pluck', label: 'Pluck' },
                { value: 'bow', label: 'Bow' },
              ]}
              value={patch.exciter}
              disabled={disabled}
              onChange={(val) => {
                const exciter: 'pluck' | 'bow' = val === 'bow' ? 'bow' : 'pluck';
                engine?.configureChannel?.(busId, {
                  synthPatch: { ...patch, exciter },
                });
                onCommitPatch(
                  (cur) => (cur.kind === 'waveguide' ? { ...cur, exciter } : { ...patch, exciter }),
                  `${coalescePrefix}:wg-exciter`
                );
              }}
            />
          )}
          {renderRow(
            'Position',
            <ScrubNumber
              aria-label={`${prefix}Pluck position`}
              value={patch.pluckPosition}
              range={[0.04, 0.5]}
              step={0.01}
              defaultValue={0.22}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, pluckPosition: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'waveguide'
                      ? { ...cur, pluckPosition: value }
                      : { ...patch, pluckPosition: value },
                  `${coalescePrefix}:wg-pos`
                )
              }
            />
          )}
          {renderRow(
            'Damping',
            <ScrubNumber
              aria-label={`${prefix}Waveguide damping`}
              value={patch.damping}
              range={[0, 1]}
              step={0.02}
              defaultValue={0.35}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, damping: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'waveguide'
                      ? { ...cur, damping: value }
                      : { ...patch, damping: value },
                  `${coalescePrefix}:wg-damp`
                )
              }
            />
          )}
          {renderRow(
            'Bright',
            <ScrubNumber
              aria-label={`${prefix}Waveguide brightness`}
              value={patch.brightness}
              range={[0, 1]}
              step={0.02}
              defaultValue={0.65}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, brightness: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'waveguide'
                      ? { ...cur, brightness: value }
                      : { ...patch, brightness: value },
                  `${coalescePrefix}:wg-bright`
                )
              }
            />
          )}
          {renderRow(
            'Stiffness',
            <ScrubNumber
              aria-label={`${prefix}Waveguide stiffness`}
              value={patch.stiffness}
              range={[0, 1]}
              step={0.02}
              defaultValue={0.15}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, stiffness: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'waveguide'
                      ? { ...cur, stiffness: value }
                      : { ...patch, stiffness: value },
                  `${coalescePrefix}:wg-stiff`
                )
              }
            />
          )}
        </>
      )}

      {patch.kind === 'granular' && (
        <>
          {renderRow(
            'Source',
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', width: '100%' }}>
              <input
                ref={granularFileRef}
                type="file"
                accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a"
                style={{ display: 'none' }}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) {
                    return;
                  }
                  setGranLoading(true);
                  const finishLoad = beginAudioLoad(`gran:${file.name}`, `Decoding ${file.name}`);
                  void loadGranularAudioFile(file, getSharedAudioContext())
                    .then((entry) => {
                      engine?.configureChannel?.(busId, {
                        synthPatch: { ...patch, sampleId: entry.id },
                      });
                      onCommitPatch(
                        (cur) =>
                          cur.kind === 'granular'
                            ? { ...cur, sampleId: entry.id }
                            : { ...patch, sampleId: entry.id },
                        `${coalescePrefix}:gran-sample`
                      );
                    })
                    .catch((err) => {
                      recordAudioTelemetryEvent(
                        'load-error',
                        `Failed to decode granular sample "${file.name}"`,
                        err instanceof Error ? err.message : String(err)
                      );
                    })
                    .finally(() => {
                      finishLoad();
                      setGranLoading(false);
                    });
                }}
              />
              <Select
                aria-label={`${prefix}Granular source`}
                size="xs"
                style={{ flex: 1, minWidth: 0 }}
                data={[
                  { value: '__builtin__', label: 'Built-in Harmonic Pad' },
                  ...loadedGranularBuffers.map((b) => ({
                    value: b.id,
                    label: `${b.name} (${b.durationSec.toFixed(1)}s)`,
                  })),
                ]}
                value={patch.sampleId ?? '__builtin__'}
                disabled={disabled || granLoading}
                onChange={(val) => {
                  const nextId = !val || val === '__builtin__' ? undefined : val;
                  engine?.configureChannel?.(busId, {
                    synthPatch: { ...patch, sampleId: nextId },
                  });
                  onCommitPatch(
                    (cur) =>
                      cur.kind === 'granular'
                        ? { ...cur, sampleId: nextId }
                        : { ...patch, sampleId: nextId },
                    `${coalescePrefix}:gran-sample`
                  );
                }}
              />
              <Button
                size="xs"
                variant="default"
                disabled={disabled || granLoading}
                onClick={() => granularFileRef.current?.click()}
              >
                {granLoading ? '…' : 'Load…'}
              </Button>
            </div>
          )}
          {renderRow(
            'Position',
            <ScrubNumber
              aria-label={`${prefix}Granular position`}
              value={patch.position}
              range={[0, 1]}
              step={0.01}
              defaultValue={0.35}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, position: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'granular'
                      ? { ...cur, position: value }
                      : { ...patch, position: value },
                  `${coalescePrefix}:gran-pos`
                )
              }
            />
          )}
          {renderRow(
            'Grain',
            <ScrubNumber
              aria-label={`${prefix}Grain size`}
              value={patch.grainSizeMs}
              range={[15, 450]}
              step={5}
              defaultValue={95}
              format={(v) => `${Math.round(v)} ms`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, grainSizeMs: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'granular'
                      ? { ...cur, grainSizeMs: value }
                      : { ...patch, grainSizeMs: value },
                  `${coalescePrefix}:gran-size`
                )
              }
            />
          )}
          {renderRow(
            'Density',
            <ScrubNumber
              aria-label={`${prefix}Grain density`}
              value={patch.density}
              range={[2, 40]}
              step={1}
              defaultValue={16}
              format={(v) => `${Math.round(v)}/s`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, density: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'granular'
                      ? { ...cur, density: value }
                      : { ...patch, density: value },
                  `${coalescePrefix}:gran-dens`
                )
              }
            />
          )}
          {renderRow(
            'Scatter',
            <ScrubNumber
              aria-label={`${prefix}Grain scatter`}
              value={patch.scatter}
              range={[0, 1]}
              step={0.02}
              defaultValue={0.18}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, scatter: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'granular'
                      ? { ...cur, scatter: value }
                      : { ...patch, scatter: value },
                  `${coalescePrefix}:gran-scat`
                )
              }
            />
          )}
          {renderRow(
            'Spray',
            <ScrubNumber
              aria-label={`${prefix}Grain spray`}
              value={patch.spray}
              range={[0, 1]}
              step={0.02}
              defaultValue={0.6}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, spray: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'granular' ? { ...cur, spray: value } : { ...patch, spray: value },
                  `${coalescePrefix}:gran-spray`
                )
              }
            />
          )}
          {renderRow(
            'Reverse',
            <ScrubNumber
              aria-label={`${prefix}Grain reverse`}
              value={patch.reverse}
              range={[0, 1]}
              step={0.02}
              defaultValue={0.15}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={
                engine
                  ? (value) =>
                      engine.configureChannel?.(busId, {
                        synthPatch: { ...patch, reverse: value },
                      })
                  : undefined
              }
              onChange={(value) =>
                onCommitPatch(
                  (cur) =>
                    cur.kind === 'granular'
                      ? { ...cur, reverse: value }
                      : { ...patch, reverse: value },
                  `${coalescePrefix}:gran-rev`
                )
              }
            />
          )}
        </>
      )}
    </>
  );
}
