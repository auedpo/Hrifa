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
          flex: '0 0 4.5rem',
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
import type { AudioEngine } from '../audio/types';
import { useOptionalCompositionSettings } from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { newDataBlockId } from '../desk';
import { DEFAULT_SEND_BUSES } from '../scene/mixerModel';
import {
  effectiveReturnBuses,
  setGainDb,
  setMasterGainDb,
  setMasterMute,
  setMute,
  setPan,
  toggleSceneSolo,
  type SceneOpResult,
} from '../scene/sceneOps';
import type { CollectionData, SceneData, TrackData } from '../scene/sceneTypes';
import {
  updateBusInsertsInList,
  updateBusSendsInList,
  updateTrackSynthPatchInList,
} from './busCommitHelpers';
import { defaultPatchForKind, SynthPatchControls } from './SynthPatchControls';

export type ChannelApplyOp = (
  fn: (list: readonly StoredDataBlock[]) => SceneOpResult,
  coalesceKey?: string
) => void;

const INSERT_ADD_OPTIONS = Object.values(INSERT_FX_REGISTRY).map((desc) => ({
  value: desc.id,
  label: desc.label,
}));

export function MasterChannelInspector({
  sceneId,
  scene,
  disabled,
  engine,
  apply,
}: {
  sceneId: string;
  scene: SceneData;
  disabled: boolean;
  engine?: AudioEngine | null;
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
          detent={{ value: 0, threshold: 0.5 }}
          suffix=" dB"
          disabled={disabled}
          placeholder="-∞"
          onPreview={
            engine
              ? (value) => engine.setMasterGainDb?.(value < GAIN_DB_MIN ? null : value)
              : undefined
          }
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
  scene,
  track,
  collection,
  disabled,
  engine,
  apply,
}: {
  busId: string;
  sceneId: string | null;
  scene?: SceneData;
  track?: TrackData;
  collection?: CollectionData;
  disabled: boolean;
  engine?: AudioEngine | null;
  apply: ChannelApplyOp;
}) {
  const settingsCtx = useOptionalCompositionSettings();
  const soloInFront = settingsCtx?.settings.soloInFront ?? false;
  const bus = track ?? collection;
  if (!bus) {
    return null;
  }
  const gainDb = bus.gainDb === undefined ? 0 : bus.gainDb;
  const pan = bus.pan ?? 0;
  const inserts: InsertFxSlot[] = bus.inserts ?? [];
  const sends: SendConfig[] = bus.sends ?? [];
  const defaultPreset = defaultPatchForKind('preset');
  const patch: SynthPatch = track?.synthPatch ?? defaultPreset;
  const returnBuses = scene
    ? effectiveReturnBuses(scene)
    : DEFAULT_SEND_BUSES.map((b) => ({ id: b.id, name: b.label }));

  function updateInsertParam(slotId: string, key: string, value: number) {
    apply(
      (list) =>
        updateBusInsertsInList(list, busId, (cur) =>
          cur.map((s) => (s.id === slotId ? { ...s, params: { ...s.params, [key]: value } } : s))
        ),
      `${busId}:ins:${slotId}:${key}`
    );
  }

  function updateSendPct(targetBusId: string, pct: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const nextDb = clamped <= 0 ? null : linearGainToDb(Math.max(0.01, clamped / 100));
    apply(
      (list) =>
        updateBusSendsInList(list, busId, (cur) => {
          const existing = cur.find((s) => s.targetBusId === targetBusId);
          return existing
            ? cur.map((s) => (s.targetBusId === targetBusId ? { ...s, gainDb: nextDb } : s))
            : [...cur, { id: `send-${targetBusId}`, targetBusId, gainDb: nextDb }];
        }),
      `${busId}:send:${targetBusId}`
    );
  }

  return (
    <>
      <Section heading="Playback">
        {sceneId && (
          <Field label="Solo">
            <SoloButton
              label="Solo"
              pressed={bus.solo ?? false}
              soloInFront={soloInFront}
              disabled={disabled}
              onToggle={(_next, event) => {
                if (event.altKey) {
                  const nextSif = !soloInFront;
                  settingsCtx?.updateSettings({ soloInFront: nextSif });
                  if (nextSif && !bus.solo) {
                    apply((list) => toggleSceneSolo(list, sceneId, busId, { additive: false }));
                  }
                  return;
                }
                apply((list) =>
                  toggleSceneSolo(list, sceneId, busId, {
                    additive: event.ctrlKey || event.metaKey,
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
            detent={{ value: 0, threshold: 0.5 }}
            suffix=" dB"
            placeholder="-∞"
            disabled={disabled}
            onPreview={
              engine
                ? (value) => engine.setChannelParam?.(busId, 'gain', dbToLinearGain(value))
                : undefined
            }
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
            detent={{ value: 0, threshold: 0.05 }}
            disabled={disabled}
            onPreview={
              engine
                ? (value) => engine.setChannelParam?.(busId, 'pan', Math.round(value * 100) / 100)
                : undefined
            }
            onChange={(value) =>
              apply((list) => setPan(list, busId, Math.round(value * 100) / 100), `${busId}:pan`)
            }
          />
        </Field>
      </Section>

      {track && (
        <Section heading="Synth">
          <SynthPatchControls
            busId={busId}
            patch={patch}
            disabled={disabled}
            engine={engine}
            coalescePrefix={`${busId}:synth`}
            renderRow={(label, control) => <Field label={label}>{control}</Field>}
            onCommitPatch={(updater, coalesceKey) =>
              apply(
                (list) => updateTrackSynthPatchInList(list, busId, defaultPreset, updater),
                coalesceKey
              )
            }
          />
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
              const slot = createInsertFxSlot(newDataBlockId(), value as InsertFxTypeId);
              apply((list) => updateBusInsertsInList(list, busId, (cur) => [...cur, slot]));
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
                  onToggle={(muted) =>
                    apply((list) =>
                      updateBusInsertsInList(list, busId, (cur) =>
                        cur.map((s) => (s.id === slot.id ? { ...s, enabled: !muted } : s))
                      )
                    )
                  }
                />
                <Button
                  size="compact-xs"
                  variant="subtle"
                  disabled={disabled}
                  aria-label={`Remove ${desc?.label ?? slot.type}`}
                  onClick={() =>
                    apply((list) =>
                      updateBusInsertsInList(list, busId, (cur) =>
                        cur.filter((s) => s.id !== slot.id)
                      )
                    )
                  }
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
                    scale={spec.curve === 'exp' ? 'log' : 'linear'}
                    format={spec.format}
                    suffix={spec.format ? '' : spec.unit ? ` ${spec.unit}` : ''}
                    disabled={disabled}
                    onPreview={
                      engine
                        ? (value) =>
                            engine.setChannelParam?.(busId, `insert:${slot.id}:${spec.key}`, value)
                        : undefined
                    }
                    onChange={(value) => updateInsertParam(slot.id, spec.key, value)}
                  />
                </Field>
              ))}
            </div>
          );
        })}
      </Section>

      <Section heading="Sends">
        {returnBuses.map((sendBus) => {
          const existing = sends.find((s) => s.targetBusId === sendBus.id);
          const pct =
            existing && existing.gainDb !== null && existing.gainDb > GAIN_DB_MIN
              ? Math.round(dbToLinearGain(Math.min(0, existing.gainDb)) * 100)
              : 0;
          return (
            <Field key={sendBus.id} label={sendBus.name}>
              <ScrubNumber
                aria-label={`${sendBus.name} Send`}
                value={pct}
                range={[0, 100]}
                step={1}
                defaultValue={0}
                suffix="%"
                disabled={disabled}
                onPreview={
                  engine
                    ? (value) => {
                        const rounded = Math.max(0, Math.min(100, Math.round(value)));
                        engine.setChannelParam?.(
                          busId,
                          `send:${sendBus.id}`,
                          rounded <= 0 ? 0 : Math.min(1, rounded / 100)
                        );
                      }
                    : undefined
                }
                onChange={(value) => updateSendPct(sendBus.id, value)}
              />
            </Field>
          );
        })}
      </Section>
    </>
  );
}
