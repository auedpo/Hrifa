import type { ReactNode } from 'react';
import { Button, MuteButton, ScrubNumber, Section, Select, SoloButton } from '../../../ui';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.4rem',
        minHeight: 'var(--ui-row-height)',
      }}
    >
      <span
        style={{
          flex: '0 0 4.8rem',
          fontSize: 'var(--mantine-font-size-xs)',
          color: 'var(--text-muted)',
        }}
      >
        {label}
      </span>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.3rem',
          flex: '1 1 auto',
          minWidth: 0,
        }}
      >
        {children}
      </div>
    </div>
  );
}
import {
  createInsertFxSlot,
  dbToLinearGain,
  GAIN_DB_MAX,
  GAIN_DB_MIN,
  linearGainToDb,
  PAN_MAX,
  PAN_MIN,
  type InsertFxSlot,
  type SendConfig,
  type SynthPatch,
} from '../audio/audioSchema';
import { INSERT_FX_REGISTRY, type InsertFxTypeId } from '../audio/insertFxRegistry';
import type { StaticInstrumentId } from '../audio/types';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { newDataBlockId } from '../desk';
import { DEFAULT_SEND_BUSES } from '../scene/mixerModel';
import {
  setBusInserts,
  setBusSends,
  setGainDb,
  setMasterGainDb,
  setMasterMute,
  setMute,
  setPan,
  setSolo,
  setTrackSynthPatch,
  type SceneOpResult,
} from '../scene/sceneOps';
import type { CollectionData, SceneData, TrackData } from '../scene/sceneTypes';

export type ChannelApplyOp = (
  fn: (list: readonly StoredDataBlock[]) => SceneOpResult,
  coalesceKey?: string
) => void;

const SYNTH_KIND_OPTIONS = [
  { value: 'preset', label: 'Preset (soundfont/wave)' },
  { value: 'subtractive', label: 'Subtractive (Filter)' },
  { value: 'fm', label: 'FM Synth (JI ratios)' },
  { value: 'am', label: 'AM Synth' },
  { value: 'pluck', label: 'Pluck (Karplus)' },
  { value: 'additive', label: 'Additive (Partials)' },
  { value: 'sampler', label: 'Sampler' },
];

const INSERT_ADD_OPTIONS = Object.values(INSERT_FX_REGISTRY).map((desc) => ({
  value: desc.id,
  label: desc.label,
}));

const PRESET_INSTRUMENT_OPTIONS: { value: StaticInstrumentId; label: string }[] = [
  { value: 'sound.tone', label: 'Tone' },
  { value: 'sound.pluck', label: 'Pluck' },
  { value: 'sound.woodblock', label: 'Woodblock' },
  { value: 'sound.drum', label: 'Drum' },
  { value: 'gm.piano', label: 'GM Piano' },
  { value: 'gm.harp', label: 'GM Harp' },
  { value: 'gm.marimba', label: 'GM Marimba' },
  { value: 'gm.flute', label: 'GM Flute' },
];

function defaultPatchForKind(kind: SynthPatch['kind']): SynthPatch {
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

export function MasterChannelInspector({
  sceneId,
  scene,
  disabled,
  apply,
}: {
  sceneId: string;
  scene: SceneData;
  disabled: boolean;
  apply: ChannelApplyOp;
}) {
  const masterGainDb = scene.masterGainDb === undefined ? 0 : scene.masterGainDb;
  return (
    <Section heading="Master Output">
      <Field label="Master Mute">
        <MuteButton
          label="Mute Master"
          pressed={scene.masterMute ?? false}
          disabled={disabled}
          onToggle={(next) => apply((list) => setMasterMute(list, sceneId, next))}
        />
      </Field>
      <Field label="Master Gain">
        <ScrubNumber
          aria-label="Master Gain dB"
          value={masterGainDb}
          range={[GAIN_DB_MIN, GAIN_DB_MAX]}
          step={0.1}
          defaultValue={0}
          suffix=" dB"
          disabled={disabled}
          placeholder="-∞"
          onChange={(value) =>
            apply(
              (list) => setMasterGainDb(list, sceneId, value < GAIN_DB_MIN ? null : value),
              'master:gain'
            )
          }
        />
      </Field>
    </Section>
  );
}

/**
 * Inspector sections for a selected Track or Collection:
 * - Solo/Mute, Gain (-60..+6 dB / -∞), Pan (-1..+1)
 * - Track SynthPatch selector + parameter scrubbers
 * - Backend-agnostic Insert FX chain rendered generically from `InsertFxDescriptor.params`
 * - Parallel Send FX scrubbers (`0..100%`)
 */
export function ChannelStripInspector({
  busId,
  sceneId,
  track,
  collection,
  disabled,
  apply,
}: {
  busId: string;
  sceneId: string | null;
  track?: TrackData;
  collection?: CollectionData;
  disabled: boolean;
  apply: ChannelApplyOp;
}) {
  const bus = track ?? collection;
  if (!bus) {
    return null;
  }
  const gainDb = bus.gainDb === undefined ? 0 : bus.gainDb;
  const pan = bus.pan ?? 0;
  const inserts: InsertFxSlot[] = bus.inserts ?? [];
  const sends: SendConfig[] = bus.sends ?? [];
  const patch: SynthPatch = track?.synthPatch ?? defaultPatchForKind('preset');

  function updateInsertParam(slotId: string, key: string, value: number) {
    apply((list) => {
      const next = inserts.map((s) =>
        s.id === slotId ? { ...s, params: { ...s.params, [key]: value } } : s
      );
      return setBusInserts(list, busId, next);
    }, `${busId}:ins:${slotId}:${key}`);
  }

  function updateSendPct(targetBusId: string, pct: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const nextDb = clamped <= 0 ? null : linearGainToDb(Math.max(0.01, clamped / 100));
    apply((list) => {
      const existing = sends.find((s) => s.targetBusId === targetBusId);
      const next = existing
        ? sends.map((s) => (s.targetBusId === targetBusId ? { ...s, gainDb: nextDb } : s))
        : [...sends, { id: `send-${targetBusId}`, targetBusId, gainDb: nextDb }];
      return setBusSends(list, busId, next);
    }, `${busId}:send:${targetBusId}`);
  }

  return (
    <>
      <Section heading="Playback">
        {sceneId && (
          <Field label="Solo">
            <SoloButton
              label="Solo"
              pressed={bus.solo ?? false}
              disabled={disabled}
              onToggle={(_next, event) => {
                const exclusive = event.ctrlKey || event.metaKey;
                apply((list) =>
                  setSolo(list, sceneId, busId, exclusive ? true : !(bus.solo ?? false), {
                    exclusive,
                  })
                );
              }}
            />
          </Field>
        )}
        <Field label="Mute">
          <MuteButton
            label="Mute"
            pressed={bus.mute}
            disabled={disabled}
            onToggle={(next) => apply((list) => setMute(list, busId, next))}
          />
        </Field>
        <Field label="Gain">
          <ScrubNumber
            aria-label="Channel Gain dB"
            value={gainDb}
            range={[GAIN_DB_MIN, GAIN_DB_MAX]}
            step={0.1}
            defaultValue={0}
            suffix=" dB"
            placeholder="-∞"
            disabled={disabled}
            onChange={(value) => apply((list) => setGainDb(list, busId, value), `${busId}:gain`)}
          />
          <Button
            size="compact-xs"
            variant={gainDb === null ? 'light' : 'default'}
            disabled={disabled}
            onClick={() => apply((list) => setGainDb(list, busId, gainDb === null ? 0 : null))}
          >
            -∞
          </Button>
        </Field>
        <Field label="Pan">
          <ScrubNumber
            aria-label="Channel Pan"
            value={pan}
            range={[PAN_MIN, PAN_MAX]}
            step={0.02}
            defaultValue={0}
            disabled={disabled}
            onChange={(value) =>
              apply((list) => setPan(list, busId, Math.round(value * 100) / 100), `${busId}:pan`)
            }
          />
        </Field>
      </Section>

      {track && (
        <Section heading="Synth">
          <Field label="Engine">
            <Select
              aria-label="Synth engine"
              size="xs"
              allowDeselect={false}
              disabled={disabled}
              data={SYNTH_KIND_OPTIONS}
              value={patch.kind}
              onChange={(value) => {
                if (!value) {
                  return;
                }
                const nextPatch = defaultPatchForKind(value as SynthPatch['kind']);
                apply((list) => setTrackSynthPatch(list, busId, nextPatch));
              }}
            />
          </Field>
          {patch.kind === 'preset' && (
            <Field label="Preset">
              <Select
                aria-label="Synth preset"
                size="xs"
                allowDeselect={false}
                disabled={disabled}
                data={PRESET_INSTRUMENT_OPTIONS}
                value={patch.instrumentId}
                onChange={(value) => {
                  if (value) {
                    apply((list) =>
                      setTrackSynthPatch(list, busId, {
                        kind: 'preset',
                        instrumentId: value as StaticInstrumentId,
                      })
                    );
                  }
                }}
              />
            </Field>
          )}
          {patch.kind === 'subtractive' && (
            <>
              <Field label="Cutoff">
                <ScrubNumber
                  aria-label="Filter cutoff Hz"
                  value={patch.filterCutoffHz}
                  range={[40, 18000]}
                  step={50}
                  defaultValue={2400}
                  suffix=" Hz"
                  disabled={disabled}
                  onChange={(value) =>
                    apply(
                      (list) =>
                        setTrackSynthPatch(list, busId, { ...patch, filterCutoffHz: value }),
                      `${busId}:synth:cutoff`
                    )
                  }
                />
              </Field>
              <Field label="Resonance">
                <ScrubNumber
                  aria-label="Filter Q"
                  value={patch.filterQ}
                  range={[0.1, 18]}
                  step={0.1}
                  defaultValue={1.5}
                  disabled={disabled}
                  onChange={(value) =>
                    apply(
                      (list) => setTrackSynthPatch(list, busId, { ...patch, filterQ: value }),
                      `${busId}:synth:q`
                    )
                  }
                />
              </Field>
            </>
          )}
          {(patch.kind === 'fm' || patch.kind === 'am') && (
            <Field label="Harmonicity">
              <ScrubNumber
                aria-label="Harmonicity"
                value={patch.harmonicity}
                range={[0.25, 16]}
                step={0.05}
                defaultValue={1.5}
                disabled={disabled}
                onChange={(value) =>
                  apply(
                    (list) => setTrackSynthPatch(list, busId, { ...patch, harmonicity: value }),
                    `${busId}:synth:harm`
                  )
                }
              />
            </Field>
          )}
          {patch.kind === 'fm' && (
            <Field label="Mod Index">
              <ScrubNumber
                aria-label="Modulation index"
                value={patch.modulationIndex}
                range={[0, 40]}
                step={0.25}
                defaultValue={4}
                disabled={disabled}
                onChange={(value) =>
                  apply(
                    (list) => setTrackSynthPatch(list, busId, { ...patch, modulationIndex: value }),
                    `${busId}:synth:mod`
                  )
                }
              />
            </Field>
          )}
          {patch.kind === 'pluck' && (
            <Field label="Damping">
              <ScrubNumber
                aria-label="Pluck damping Hz"
                value={patch.dampeningHz}
                range={[200, 12000]}
                step={100}
                defaultValue={4200}
                suffix=" Hz"
                disabled={disabled}
                onChange={(value) =>
                  apply(
                    (list) => setTrackSynthPatch(list, busId, { ...patch, dampeningHz: value }),
                    `${busId}:synth:damp`
                  )
                }
              />
            </Field>
          )}
        </Section>
      )}

      <Section heading="Insert FX">
        <Field label="Add Insert">
          <Select
            aria-label="Add Insert FX"
            size="xs"
            placeholder="+ Select FX"
            value={null}
            disabled={disabled}
            data={INSERT_ADD_OPTIONS}
            onChange={(value) => {
              if (!value) {
                return;
              }
              const next = [
                ...inserts,
                createInsertFxSlot(newDataBlockId(), value as InsertFxTypeId),
              ];
              apply((list) => setBusInserts(list, busId, next));
            }}
          />
        </Field>
        {inserts.map((slot) => {
          const desc = INSERT_FX_REGISTRY[slot.type];
          return (
            <div key={slot.id} data-testid={`insert-fx-${slot.type}`}>
              <Field label={desc?.label ?? slot.type}>
                <MuteButton
                  label={`Bypass ${desc?.label ?? slot.type}`}
                  pressed={!slot.enabled}
                  disabled={disabled}
                  onToggle={(muted) => {
                    const next = inserts.map((s) =>
                      s.id === slot.id ? { ...s, enabled: !muted } : s
                    );
                    apply((list) => setBusInserts(list, busId, next));
                  }}
                />
                <Button
                  size="compact-xs"
                  variant="subtle"
                  disabled={disabled}
                  aria-label={`Remove ${desc?.label ?? slot.type}`}
                  onClick={() => {
                    const next = inserts.filter((s) => s.id !== slot.id);
                    apply((list) => setBusInserts(list, busId, next));
                  }}
                >
                  ×
                </Button>
              </Field>
              {desc?.params.map((spec) => (
                <Field key={spec.key} label={spec.label}>
                  <ScrubNumber
                    aria-label={`${desc.label} ${spec.label}`}
                    value={slot.params[spec.key] ?? spec.default}
                    range={[spec.min, spec.max]}
                    step={spec.step ?? (spec.max - spec.min) / 100}
                    defaultValue={spec.default}
                    suffix={spec.unit ? ` ${spec.unit}` : ''}
                    disabled={disabled}
                    onChange={(value) => updateInsertParam(slot.id, spec.key, value)}
                  />
                </Field>
              ))}
            </div>
          );
        })}
      </Section>

      <Section heading="Sends">
        {DEFAULT_SEND_BUSES.map((sendBus) => {
          const existing = sends.find((s) => s.targetBusId === sendBus.id);
          const pct =
            existing && existing.gainDb !== null && existing.gainDb > GAIN_DB_MIN
              ? Math.round(dbToLinearGain(Math.min(0, existing.gainDb)) * 100)
              : 0;
          return (
            <Field key={sendBus.id} label={sendBus.label}>
              <ScrubNumber
                aria-label={`${sendBus.label} Send`}
                value={pct}
                range={[0, 100]}
                step={1}
                defaultValue={0}
                suffix="%"
                disabled={disabled}
                onChange={(value) => updateSendPct(sendBus.id, value)}
              />
            </Field>
          );
        })}
      </Section>
    </>
  );
}
