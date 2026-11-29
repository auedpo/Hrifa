import { useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Textarea } from '@mantine/core';
import {
  CSOUND_PRESETS,
  getCsoundPreset,
  getSharedAudioContext,
  listGranularBuffers,
  loadGranularAudioFile,
  subscribeGranularBuffers,
} from '../../../lib/audio';
import { Button, ScrubNumber, Select } from '../../../ui';
import type { SynthPatch } from '../audio/audioSchema';
import { beginAudioLoad, recordAudioTelemetryEvent } from '../audio/audioTelemetryStore';
import type { AudioEngine } from '../audio/types';

export const MODAL_RATIO_PRESETS: Record<string, { label: string; ratios: number[] }> = {
  jiBell: { label: 'JI 7-Limit Bell', ratios: [1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5.25] },
  string: { label: 'Acoustic String', ratios: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  openTube: { label: 'Open Tube', ratios: [1, 2, 3, 4, 5, 6, 7, 8] },
  closedTube: { label: 'Closed Tube (Odd)', ratios: [1, 3, 5, 7, 9, 11, 13, 15] },
  beam: { label: 'Free Beam', ratios: [1, 2.756, 5.404, 8.933, 13.344] },
  marimba: { label: 'Marimba Bar', ratios: [1, 3.98, 9.2, 15.8] },
  membrane: {
    label: 'Circular Membrane',
    ratios: [1, 1.593, 2.136, 2.295, 2.653, 2.917, 3.155, 3.5],
  },
  drumhead: { label: 'Drumhead', ratios: [1, 1.593, 2.136, 2.295, 2.917, 3.598] },
  plate: { label: 'Square Plate', ratios: [1, 1.618, 2.0, 2.5, 3.2, 3.85, 4.4, 5.1] },
  gamelan: { label: 'Gamelan Bronze', ratios: [1, 1.414, 2.02, 2.83, 3.65, 4.48, 5.32] },
};

export function WorkletSynthPatchControls({
  busId,
  patch,
  disabled,
  engine,
  prefix,
  coalescePrefix,
  renderRow,
  onCommitPatch,
}: {
  busId: string;
  patch: Extract<SynthPatch, { kind: 'modal' | 'waveguide' | 'granular' | 'csound' }>;
  disabled: boolean;
  engine?: AudioEngine | null;
  prefix: string;
  coalescePrefix: string;
  renderRow: (label: string, control: ReactNode) => ReactNode;
  onCommitPatch: (updater: (current: SynthPatch) => SynthPatch, coalesceKey?: string) => void;
}) {
  const granularFileRef = useRef<HTMLInputElement | null>(null);
  const [granLoading, setGranLoading] = useState(false);
  const [editingOrc, setEditingOrc] = useState(false);
  const [orcDraft, setOrcDraft] = useState('');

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

  if (patch.kind === 'modal') {
    const commitModal = <K extends keyof Extract<SynthPatch, { kind: 'modal' }>>(
      key: K,
      value: Extract<SynthPatch, { kind: 'modal' }>[K],
      suffix: string
    ) =>
      onCommitPatch(
        (cur) => (cur.kind === 'modal' ? { ...cur, [key]: value } : { ...patch, [key]: value }),
        `${coalescePrefix}:${suffix}`
      );
    const previewModal = <K extends keyof Extract<SynthPatch, { kind: 'modal' }>>(
      key: K,
      value: Extract<SynthPatch, { kind: 'modal' }>[K]
    ) => engine?.configureChannel?.(busId, { synthPatch: { ...patch, [key]: value } });

    return (
      <>
        {renderRow(
          'Exciter',
          <Select
            aria-label={`${prefix}Modal exciter`}
            size="xs"
            data={[
              { value: 'mallet', label: 'Mallet' },
              { value: 'bow', label: 'Bow / Breath' },
              { value: 'both', label: 'Mallet + Bow' },
            ]}
            value={patch.exciter ?? 'mallet'}
            disabled={disabled}
            onChange={(val) => {
              const exciter: 'mallet' | 'bow' | 'both' =
                val === 'bow' || val === 'both' ? val : 'mallet';
              previewModal('exciter', exciter);
              commitModal('exciter', exciter, 'modal-exciter');
            }}
          />
        )}
        {renderRow(
          'Geometry',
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
              previewModal('ratios', nextRatios);
              commitModal('ratios', nextRatios, 'modal-spectrum');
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
            onPreview={engine ? (v) => previewModal('decaySec', v) : undefined}
            onChange={(v) => commitModal('decaySec', v, 'modal-decay')}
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
            onPreview={engine ? (v) => previewModal('damping', v) : undefined}
            onChange={(v) => commitModal('damping', v, 'modal-damp')}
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
            onPreview={engine ? (v) => previewModal('strikeHardness', v) : undefined}
            onChange={(v) => commitModal('strikeHardness', v, 'modal-hard')}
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
            onPreview={engine ? (v) => previewModal('inharmonicity', v) : undefined}
            onChange={(v) => commitModal('inharmonicity', v, 'modal-stretch')}
          />
        )}
        {(patch.exciter === 'bow' || patch.exciter === 'both') && (
          <>
            {renderRow(
              'Bow Tone',
              <ScrubNumber
                aria-label={`${prefix}Modal bow tone`}
                value={patch.noiseTone ?? 0.55}
                range={[0, 1]}
                step={0.02}
                defaultValue={0.55}
                format={(v) => `${Math.round(v * 100)}%`}
                disabled={disabled}
                onPreview={engine ? (v) => previewModal('noiseTone', v) : undefined}
                onChange={(v) => commitModal('noiseTone', v, 'modal-tone')}
              />
            )}
            {renderRow(
              'Attack',
              <ScrubNumber
                aria-label={`${prefix}Modal bow attack`}
                value={patch.attackSec ?? 0.12}
                range={[0.005, 1.5]}
                step={0.01}
                defaultValue={0.12}
                format={(v) => `${Math.round(v * 1000)} ms`}
                disabled={disabled}
                onPreview={engine ? (v) => previewModal('attackSec', v) : undefined}
                onChange={(v) => commitModal('attackSec', v, 'modal-atk')}
              />
            )}
          </>
        )}
        {renderRow(
          'Body',
          <ScrubNumber
            aria-label={`${prefix}Modal body resonance`}
            value={patch.bodyResonance ?? 0.25}
            range={[0, 1]}
            step={0.02}
            defaultValue={0.25}
            format={(v) => `${Math.round(v * 100)}%`}
            disabled={disabled}
            onPreview={engine ? (v) => previewModal('bodyResonance', v) : undefined}
            onChange={(v) => commitModal('bodyResonance', v, 'modal-body')}
          />
        )}
      </>
    );
  }

  if (patch.kind === 'waveguide') {
    const commitWg = <K extends keyof Extract<SynthPatch, { kind: 'waveguide' }>>(
      key: K,
      value: Extract<SynthPatch, { kind: 'waveguide' }>[K],
      suffix: string
    ) =>
      onCommitPatch(
        (cur) => (cur.kind === 'waveguide' ? { ...cur, [key]: value } : { ...patch, [key]: value }),
        `${coalescePrefix}:${suffix}`
      );
    const previewWg = <K extends keyof Extract<SynthPatch, { kind: 'waveguide' }>>(
      key: K,
      value: Extract<SynthPatch, { kind: 'waveguide' }>[K]
    ) => engine?.configureChannel?.(busId, { synthPatch: { ...patch, [key]: value } });

    return (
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
              previewWg('exciter', exciter);
              commitWg('exciter', exciter, 'wg-exciter');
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
            onPreview={engine ? (v) => previewWg('pluckPosition', v) : undefined}
            onChange={(v) => commitWg('pluckPosition', v, 'wg-pos')}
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
            onPreview={engine ? (v) => previewWg('damping', v) : undefined}
            onChange={(v) => commitWg('damping', v, 'wg-damp')}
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
            onPreview={engine ? (v) => previewWg('brightness', v) : undefined}
            onChange={(v) => commitWg('brightness', v, 'wg-bright')}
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
            onPreview={engine ? (v) => previewWg('stiffness', v) : undefined}
            onChange={(v) => commitWg('stiffness', v, 'wg-stiff')}
          />
        )}
      </>
    );
  }

  if (patch.kind === 'csound') {
    const preset = getCsoundPreset(patch.presetId);
    const commitCs = <K extends keyof Extract<SynthPatch, { kind: 'csound' }>>(
      key: K,
      value: Extract<SynthPatch, { kind: 'csound' }>[K],
      suffix: string
    ) =>
      onCommitPatch(
        (cur) => (cur.kind === 'csound' ? { ...cur, [key]: value } : { ...patch, [key]: value }),
        `${coalescePrefix}:${suffix}`
      );
    const previewCs = <K extends keyof Extract<SynthPatch, { kind: 'csound' }>>(
      key: K,
      value: Extract<SynthPatch, { kind: 'csound' }>[K]
    ) => engine?.configureChannel?.(busId, { synthPatch: { ...patch, [key]: value } });

    const kKeys = ['k1', 'k2', 'k3', 'k4'] as const;

    return (
      <>
        {renderRow(
          'Preset',
          <Select
            aria-label={`${prefix}Csound preset`}
            size="xs"
            data={CSOUND_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
            value={preset.id}
            disabled={disabled}
            onChange={(val) => {
              if (!val) {
                return;
              }
              const nextPreset = getCsoundPreset(val);
              const nextPatch: Extract<SynthPatch, { kind: 'csound' }> = {
                kind: 'csound',
                presetId: nextPreset.id,
                orc: undefined,
                k1: nextPreset.defaultK[0],
                k2: nextPreset.defaultK[1],
                k3: nextPreset.defaultK[2],
                k4: nextPreset.defaultK[3],
              };
              setEditingOrc(false);
              engine?.configureChannel?.(busId, { synthPatch: nextPatch });
              onCommitPatch(() => nextPatch, `${coalescePrefix}:cs-preset`);
            }}
          />
        )}
        {kKeys.map((kKey, idx) =>
          renderRow(
            preset.kLabels[idx],
            <ScrubNumber
              key={kKey}
              aria-label={`${prefix}Csound ${preset.kLabels[idx]}`}
              value={patch[kKey]}
              range={[0, 1]}
              step={0.02}
              defaultValue={preset.defaultK[idx]}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={disabled}
              onPreview={engine ? (v) => previewCs(kKey, v) : undefined}
              onChange={(v) => commitCs(kKey, v, `cs-${kKey}`)}
            />
          )
        )}
        {renderRow(
          '.orc',
          <div style={{ display: 'flex', gap: 4, width: '100%' }}>
            <Button
              size="xs"
              variant="default"
              disabled={disabled}
              onClick={() => {
                if (!editingOrc) {
                  setOrcDraft(patch.orc ?? preset.orc);
                  setEditingOrc(true);
                } else {
                  setEditingOrc(false);
                }
              }}
            >
              {editingOrc ? 'Hide .orc' : 'Edit .orc'}
            </Button>
            {editingOrc && (
              <Button
                size="xs"
                variant="light"
                disabled={disabled}
                onClick={() => {
                  const trimmed = orcDraft.trim();
                  const nextOrc = trimmed.length > 0 ? trimmed : undefined;
                  previewCs('orc', nextOrc);
                  commitCs('orc', nextOrc, 'cs-orc');
                }}
              >
                Compile
              </Button>
            )}
          </div>
        )}
        {editingOrc && (
          <Textarea
            aria-label={`${prefix}Csound orchestra code`}
            size="xs"
            autosize
            minRows={6}
            maxRows={14}
            styles={{ input: { fontFamily: 'var(--font-mono)' } }}
            value={orcDraft}
            disabled={disabled}
            onChange={(e) => setOrcDraft(e.currentTarget.value)}
          />
        )}
      </>
    );
  }

  const commitGran = <K extends keyof Extract<SynthPatch, { kind: 'granular' }>>(
    key: K,
    value: Extract<SynthPatch, { kind: 'granular' }>[K],
    suffix: string
  ) =>
    onCommitPatch(
      (cur) => (cur.kind === 'granular' ? { ...cur, [key]: value } : { ...patch, [key]: value }),
      `${coalescePrefix}:${suffix}`
    );
  const previewGran = <K extends keyof Extract<SynthPatch, { kind: 'granular' }>>(
    key: K,
    value: Extract<SynthPatch, { kind: 'granular' }>[K]
  ) => engine?.configureChannel?.(busId, { synthPatch: { ...patch, [key]: value } });

  return (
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
                  previewGran('sampleId', entry.id);
                  commitGran('sampleId', entry.id, 'gran-sample');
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
              previewGran('sampleId', nextId);
              commitGran('sampleId', nextId, 'gran-sample');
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
          onPreview={engine ? (v) => previewGran('position', v) : undefined}
          onChange={(v) => commitGran('position', v, 'gran-pos')}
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
          onPreview={engine ? (v) => previewGran('grainSizeMs', v) : undefined}
          onChange={(v) => commitGran('grainSizeMs', v, 'gran-size')}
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
          onPreview={engine ? (v) => previewGran('density', v) : undefined}
          onChange={(v) => commitGran('density', v, 'gran-dens')}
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
          onPreview={engine ? (v) => previewGran('scatter', v) : undefined}
          onChange={(v) => commitGran('scatter', v, 'gran-scat')}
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
          onPreview={engine ? (v) => previewGran('spray', v) : undefined}
          onChange={(v) => commitGran('spray', v, 'gran-spray')}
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
          onPreview={engine ? (v) => previewGran('reverse', v) : undefined}
          onChange={(v) => commitGran('reverse', v, 'gran-rev')}
        />
      )}
    </>
  );
}
