import {
  memo,
  Profiler,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Button,
  ChevronDownGlyph,
  CloseIconButton,
  DragGrip,
  MuteButton,
  Row,
  ScrubNumber,
  Section,
  Select,
  SoloButton,
  Toggle,
} from '../../../ui';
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
import { MASTER_BUS_ID, type AudioEngine } from '../audio/types';
import {
  useSoloInFrontNow,
  useSoloInFrontWhen,
  useOptionalCompositionSettingsActions,
} from '../compositionSettings';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { newDataBlockId } from '../desk';
import { noteSectionCommit } from '../layout/panelProbe';
import { updateMasterInsertsInList } from '../scene/masterOps';
import { DEFAULT_SEND_BUSES } from '../scene/mixerModel';
import { setTrackReturn } from '../scene/returnTrackOps';
import {
  setGainDb,
  setMasterGainDb,
  setMasterMute,
  setMute,
  setPan,
  setBusSends,
  toggleSceneSolo,
  type SceneOpResult,
} from '../scene/sceneOps';
import type { CollectionData, SceneData, TrackData } from '../scene/sceneTypes';
import {
  updateBusInsertsInList,
  updateBusSendsInList,
  updateTrackSynthPatchInList,
} from './busCommitHelpers';
import { clearGainPreview, setGainPreview } from './gainPreviewStore';
import { defaultPatchForKind, SynthPatchControls } from './SynthPatchControls';
import classes from './ScenePanels.module.css';

export type ChannelApplyOp = (
  fn: (list: readonly StoredDataBlock[]) => SceneOpResult,
  coalesceKey?: string
) => void;

type InsertUpdate = (
  updater: (current: InsertFxSlot[]) => InsertFxSlot[],
  coalesceKey?: string
) => void;

const INSERT_ADD_OPTIONS = Object.values(INSERT_FX_REGISTRY).map((desc) => ({
  value: desc.id,
  label: desc.label,
}));

const NO_INSERTS: InsertFxSlot[] = [];
const NO_SENDS: SendConfig[] = [];

/**
 * Counts the commits of one Properties section (`panelProbe.ts`, the redraw guard). The section is memoized
 * around this, so it commits only when its own props change.
 */
function Counted({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Profiler id={id} onRender={() => noteSectionCommit(id)}>
      {children}
    </Profiler>
  );
}

const MasterOutputSection = memo(function MasterOutputSection({
  sceneId,
  masterMute,
  masterGainDb,
  disabled,
  engine,
  apply,
}: {
  sceneId: string;
  masterMute: boolean;
  masterGainDb: number | null;
  disabled: boolean;
  engine?: AudioEngine | null;
  apply: ChannelApplyOp;
}) {
  return (
    <Section heading="Master Output" collapsible defaultOpen>
      <Row name="Master Mute">
        <MuteButton
          label="Mute Master"
          pressed={masterMute}
          disabled={disabled}
          onToggle={(next) => apply((list) => setMasterMute(list, sceneId, next))}
        />
      </Row>
      <Row name="Master Gain">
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
      </Row>
    </Section>
  );
});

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
  const update = useCallback<InsertUpdate>(
    (updater, key) => apply((list) => updateMasterInsertsInList(list, sceneId, updater), key),
    [apply, sceneId]
  );
  return (
    <>
      <MasterOutputSection
        sceneId={sceneId}
        masterMute={scene.masterMute ?? false}
        masterGainDb={scene.masterGainDb === undefined ? 0 : scene.masterGainDb}
        disabled={disabled}
        engine={engine}
        apply={apply}
      />
      <InsertFxSection
        inserts={scene.masterInserts ?? NO_INSERTS}
        busId={MASTER_BUS_ID}
        disabled={disabled}
        engine={engine}
        update={update}
      />
    </>
  );
}

type DropSide = 'before' | 'after';

/**
 * One Insert FX card. Memoized: every handler is stable (they take the slot id or index), so an add, remove
 * or edit on another card leaves this one alone.
 */
const InsertFxItemCard = memo(function InsertFxItemCard({
  slot,
  index,
  busId,
  disabled,
  engine,
  dropSide,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onToggleBypass,
  onRemove,
  onParamChange,
}: {
  slot: InsertFxSlot;
  index: number;
  busId: string;
  disabled: boolean;
  engine?: AudioEngine | null;
  dropSide?: DropSide;
  onDragStart: (index: number) => void;
  onDragOver: (index: number, side: DropSide) => void;
  onDrop: () => void;
  onDragEnd: () => void;
  onToggleBypass: (slotId: string, muted: boolean) => void;
  onRemove: (slotId: string) => void;
  onParamChange: (slotId: string, key: string, value: number) => void;
}) {
  const [open, setOpen] = useState(true);
  const desc = INSERT_FX_REGISTRY[slot.type];
  const label = desc?.label ?? slot.type;

  return (
    <Counted id={`insert-fx-card:${slot.id}`}>
      <div
        className={`${classes.card} ${!slot.enabled ? classes.cardMuted : ''}`}
        data-testid={`insert-fx-${slot.type}`}
        data-open={String(open)}
        data-drop-side={dropSide}
        onDragOver={(event) => {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          onDragOver(index, event.clientY > rect.top + rect.height / 2 ? 'after' : 'before');
        }}
        onDrop={(event) => {
          event.preventDefault();
          onDrop();
        }}
      >
        <div
          className={classes.cardHead}
          draggable={!disabled}
          onDragStart={(event) => {
            event.dataTransfer?.setData('text/plain', `fx:${index}:${slot.id}`);
            onDragStart(index);
          }}
          onDragEnd={onDragEnd}
        >
          <button
            type="button"
            className={classes.cardToggle}
            aria-expanded={open}
            onClick={() => setOpen((cur) => !cur)}
          >
            <ChevronDownGlyph size={12} className={classes.cardChevron} />
            <span className={classes.cardName} title={label}>
              {label}
            </span>
          </button>
          <MuteButton
            label={`Bypass ${label}`}
            pressed={!slot.enabled}
            disabled={disabled}
            onToggle={(muted) => onToggleBypass(slot.id, muted)}
          />
          <CloseIconButton
            label={`Remove ${label}`}
            disabled={disabled}
            onClick={() => onRemove(slot.id)}
          />
          <DragGrip axis="vertical" />
        </div>
        <div className={classes.cardBody}>
          {desc?.params.map((spec) => (
            <Row key={spec.key} name={spec.label}>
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
                onChange={(value) => onParamChange(slot.id, spec.key, value)}
              />
            </Row>
          ))}
        </div>
      </div>
    </Counted>
  );
});

/**
 * The Insert FX section (Add Insert, cards with bypass, drag-reorder, remove, params) for any bus. Memoized:
 * it redraws only when the list, the bus, the lock or the engine change (`update` must be stable).
 */
export const InsertFxSection = memo(function InsertFxSection({
  inserts,
  busId,
  disabled,
  engine,
  update,
}: {
  inserts: InsertFxSlot[];
  /** The id the engine addresses the chain by (a track or group id, or `master`). */
  busId: string;
  disabled: boolean;
  engine?: AudioEngine | null;
  update: InsertUpdate;
}) {
  // The drag lives in refs (the handlers stay stable); only the drop marker is state.
  const dragIndex = useRef<number | null>(null);
  const dropRef = useRef<{ index: number; side: DropSide } | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; side: DropSide } | null>(null);

  const setDrop = useCallback((next: { index: number; side: DropSide } | null) => {
    dropRef.current = next;
    setDropTarget((cur) => (cur?.index === next?.index && cur?.side === next?.side ? cur : next));
  }, []);

  const updateInsertParam = useCallback(
    (slotId: string, key: string, value: number) => {
      update(
        (cur) =>
          cur.map((s) => (s.id === slotId ? { ...s, params: { ...s.params, [key]: value } } : s)),
        `${busId}:ins:${slotId}:${key}`
      );
    },
    [update, busId]
  );

  const reorderInsert = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) {
        return;
      }
      update((cur) => {
        if (fromIndex >= cur.length || toIndex >= cur.length) {
          return cur;
        }
        const next = [...cur];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next;
      });
    },
    [update]
  );

  const onDragStart = useCallback((index: number) => {
    dragIndex.current = index;
  }, []);
  const onDragOver = useCallback(
    (index: number, side: DropSide) => {
      if (dragIndex.current !== null && dragIndex.current !== index) {
        setDrop({ index, side });
      }
    },
    [setDrop]
  );
  const onDrop = useCallback(() => {
    const from = dragIndex.current;
    const target = dropRef.current;
    if (from !== null && target) {
      let to = target.side === 'after' ? target.index + 1 : target.index;
      if (from < to) {
        to -= 1;
      }
      reorderInsert(from, to);
    }
    dragIndex.current = null;
    setDrop(null);
  }, [reorderInsert, setDrop]);
  const onDragEnd = useCallback(() => {
    dragIndex.current = null;
    setDrop(null);
  }, [setDrop]);
  const onToggleBypass = useCallback(
    (slotId: string, muted: boolean) =>
      update((cur) => cur.map((s) => (s.id === slotId ? { ...s, enabled: !muted } : s))),
    [update]
  );
  const onRemove = useCallback(
    (slotId: string) => update((cur) => cur.filter((s) => s.id !== slotId)),
    [update]
  );

  return (
    <Counted id="insert-fx">
      <Section
        heading="Insert FX"
        collapsible
        defaultOpen
        aside={
          inserts.length > 0 ? (
            <span className={classes.asideSummary}>{inserts.length}</span>
          ) : undefined
        }
      >
        <Row name="Add Insert">
          <Select
            className={classes.grow}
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
              update((cur) => [...cur, slot]);
            }}
          />
        </Row>
        <div className={classes.cards}>
          {inserts.map((slot, index) => (
            <InsertFxItemCard
              key={slot.id}
              slot={slot}
              index={index}
              busId={busId}
              disabled={disabled}
              engine={engine}
              dropSide={dropTarget?.index === index ? dropTarget.side : undefined}
              onDragStart={onDragStart}
              onDragOver={onDragOver}
              onDrop={onDrop}
              onDragEnd={onDragEnd}
              onToggleBypass={onToggleBypass}
              onRemove={onRemove}
              onParamChange={updateInsertParam}
            />
          ))}
        </div>
      </Section>
    </Counted>
  );
});

/** Solo, Mute, Gain, Pan and the Return toggle of one bus. Memoized on the primitives it draws. */
const ChannelStripSection = memo(function ChannelStripSection({
  busId,
  sceneId,
  solo,
  mute,
  gainDb,
  pan,
  objectCount,
  isTrack,
  isReturn,
  returnToggleReason,
  disabled,
  engine,
  apply,
}: {
  busId: string;
  sceneId: string | null;
  solo: boolean;
  mute: boolean;
  gainDb: number | null;
  pan: number;
  objectCount?: number;
  isTrack: boolean;
  isReturn: boolean;
  returnToggleReason?: string | null;
  disabled: boolean;
  engine?: AudioEngine | null;
  apply: ChannelApplyOp;
}) {
  const settingsCtx = useOptionalCompositionSettingsActions();
  const soloInFrontNow = useSoloInFrontNow();
  const soloInFront = useSoloInFrontWhen(solo);
  // A drag cut off by an unmount or a selection change must not leave the mixer showing a preview.
  useEffect(() => () => clearGainPreview(busId), [busId]);
  return (
    <Counted id="channel-strip">
      <Section
        heading="Playback"
        collapsible
        defaultOpen
        aside={
          objectCount !== undefined ? (
            <span className={classes.asideSummary}>
              {objectCount === 1 ? '1 object' : `${objectCount} objects`}
            </span>
          ) : undefined
        }
      >
        <Row name={sceneId ? 'Solo / Mute' : 'Mute'}>
          {sceneId && (
            <SoloButton
              label="Solo"
              pressed={solo}
              soloInFront={soloInFront}
              disabled={disabled}
              onToggle={(_next, event) => {
                if (event.altKey) {
                  const nextSif = !soloInFrontNow();
                  settingsCtx?.updateSettings({ soloInFront: nextSif });
                  if (nextSif && !solo) {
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
          )}
          <MuteButton
            label="Mute"
            pressed={mute}
            disabled={disabled}
            onToggle={(next) => apply((list) => setMute(list, busId, next))}
          />
        </Row>
        <Row name="Gain">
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
            onPreview={(value) => {
              engine?.setChannelParam?.(busId, 'gain', dbToLinearGain(value));
              // Cancel reverts through onPreview(start value): that equals the committed value, so clear.
              if (value === gainDb) {
                clearGainPreview(busId);
              } else {
                setGainPreview(busId, value);
              }
            }}
            onChange={(value) => {
              clearGainPreview(busId);
              apply((list) => setGainDb(list, busId, value), `${busId}:gain`);
            }}
          />
          <Button
            size="compact-xs"
            variant={gainDb === null ? 'light' : 'default'}
            disabled={disabled}
            onClick={() => apply((list) => setGainDb(list, busId, gainDb === null ? 0 : null))}
          >
            -∞
          </Button>
        </Row>
        <Row name="Pan">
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
        </Row>
        {isTrack && (
          <Row name="Return track">
            <Toggle
              pressed={isReturn}
              disabled={disabled || Boolean(returnToggleReason)}
              onPressedChange={(next) => apply((list) => setTrackReturn(list, busId, next))}
            >
              Return
            </Toggle>
            {returnToggleReason ? (
              <span className={classes.asideSummary}>{returnToggleReason}</span>
            ) : null}
          </Row>
        )}
      </Section>
    </Counted>
  );
});

/** The track synthesizer patch editor. Memoized on the patch object (replaced, never mutated). */
const SynthSection = memo(function SynthSection({
  busId,
  synthPatch,
  disabled,
  engine,
  apply,
}: {
  busId: string;
  synthPatch: SynthPatch | undefined;
  disabled: boolean;
  engine?: AudioEngine | null;
  apply: ChannelApplyOp;
}) {
  const defaultPreset = useMemo(() => defaultPatchForKind('preset'), []);
  const patch: SynthPatch = synthPatch ?? defaultPreset;
  return (
    <Section heading="Synth" collapsible defaultOpen>
      <SynthPatchControls
        busId={busId}
        patch={patch}
        disabled={disabled}
        engine={engine}
        coalescePrefix={`${busId}:synth`}
        renderRow={(label, control) => <Row name={label}>{control}</Row>}
        onCommitPatch={(updater, coalesceKey) =>
          apply(
            (list) => updateTrackSynthPatchInList(list, busId, defaultPreset, updater),
            coalesceKey
          )
        }
      />
    </Section>
  );
});

/** The send levels of one bus. Memoized on the sends list and the target lists (kept by value by the caller). */
const SendsSection = memo(function SendsSection({
  busId,
  sends,
  returns,
  sceneTracks,
  disabled,
  engine,
  apply,
}: {
  busId: string;
  sends: SendConfig[];
  /** The scene's return tracks; omitted when there is no scene (the default buses show). */
  returns?: { id: string; name: string }[];
  sceneTracks?: { id: string; name: string }[];
  disabled: boolean;
  engine?: AudioEngine | null;
  apply: ChannelApplyOp;
}) {
  const returnBuses = returns ?? DEFAULT_SEND_BUSES.map((b) => ({ id: b.id, name: b.label }));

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

  const rowTargets = [...returnBuses];
  for (const send of sends) {
    if (!rowTargets.some((target) => target.id === send.targetBusId)) {
      const named = sceneTracks?.find((candidate) => candidate.id === send.targetBusId);
      rowTargets.push({ id: send.targetBusId, name: named?.name ?? send.targetBusId });
    }
  }
  const addSendOptions = (sceneTracks ?? [])
    .filter((candidate) => candidate.id !== busId && !rowTargets.some((t) => t.id === candidate.id))
    .map((candidate) => ({ value: candidate.id, label: candidate.name }));
  const sendRows = rowTargets.map((sendBus) => {
    const existing = sends.find((s) => s.targetBusId === sendBus.id);
    const pct =
      existing && existing.gainDb !== null && existing.gainDb > GAIN_DB_MIN
        ? Math.round(dbToLinearGain(Math.min(0, existing.gainDb)) * 100)
        : 0;
    return { sendBus, pct };
  });
  const activeSendLabel = sendRows
    .filter((entry) => entry.pct > 0)
    .map((entry) => `${entry.sendBus.name} ${entry.pct}%`)
    .join(' · ');

  return (
    <Counted id="sends">
      <Section
        heading="Sends"
        collapsible
        defaultOpen
        aside={
          activeSendLabel ? (
            <span className={classes.asideSummary}>{activeSendLabel}</span>
          ) : undefined
        }
      >
        {sendRows.map(({ sendBus, pct }) => (
          <Row key={sendBus.id} name={sendBus.name}>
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
          </Row>
        ))}
        <Row name="Add send">
          <Select
            className={classes.grow}
            aria-label="Add send"
            size="xs"
            placeholder="+ Select track"
            value={null}
            disabled={disabled}
            data={addSendOptions}
            onChange={(value) => {
              if (!value) {
                return;
              }
              apply((list) =>
                setBusSends(list, busId, [
                  ...sends,
                  { id: `send-${value}`, targetBusId: value, gainDb: -12 },
                ])
              );
            }}
          />
        </Row>
      </Section>
    </Counted>
  );
});

/**
 * Inspector sections for a selected Track or Collection:
 * - Solo/Mute (combined row), Gain (-60..+6 dB / -∞), Pan (-1..+1)
 * - Track SynthPatch selector + parameter scrubbers
 * - Backend-agnostic Insert FX chain with vertical drag-to-reorder
 * - Parallel Send FX scrubbers (`0..100%`)
 * Each section is memoized and gets only what it draws, so a change in one (an Insert FX added) leaves the
 * others alone. `apply` must be stable for that to hold.
 */
export function ChannelStripInspector({
  busId,
  sceneId,
  scene,
  hasScene,
  returns,
  sceneTracks,
  returnToggleReason,
  track,
  collection,
  objectCount,
  disabled,
  engine,
  apply,
}: {
  busId: string;
  sceneId: string | null;
  scene?: SceneData;
  /** Whether the scene exists (so `returns` is used); `scene` given counts as true. */
  hasScene?: boolean;
  /** The scene's return tracks (ids are Track ids); omitted when there is no scene. */
  returns?: { id: string; name: string }[];
  /** Every track of the scene (ids and names): send targets and the names of existing sends. */
  sceneTracks?: { id: string; name: string }[];
  /** Why the "Return" toggle cannot be used on this track, or null when it can. */
  returnToggleReason?: string | null;
  track?: TrackData;
  collection?: CollectionData;
  objectCount?: number;
  disabled: boolean;
  engine?: AudioEngine | null;
  apply: ChannelApplyOp;
}) {
  const update = useCallback<InsertUpdate>(
    (updater, key) => apply((list) => updateBusInsertsInList(list, busId, updater), key),
    [apply, busId]
  );
  const bus = track ?? collection;
  if (!bus) {
    return null;
  }
  const withScene = hasScene ?? scene !== undefined;

  return (
    <>
      <ChannelStripSection
        busId={busId}
        sceneId={sceneId}
        solo={bus.solo ?? false}
        mute={bus.mute}
        gainDb={bus.gainDb === undefined ? 0 : bus.gainDb}
        pan={bus.pan ?? 0}
        objectCount={objectCount}
        isTrack={track !== undefined}
        isReturn={track?.isReturn === true}
        returnToggleReason={returnToggleReason}
        disabled={disabled}
        engine={engine}
        apply={apply}
      />

      {track && (
        <Counted id="synth">
          <SynthSection
            busId={busId}
            synthPatch={track.synthPatch}
            disabled={disabled}
            engine={engine}
            apply={apply}
          />
        </Counted>
      )}

      <InsertFxSection
        inserts={bus.inserts ?? NO_INSERTS}
        busId={busId}
        disabled={disabled}
        engine={engine}
        update={update}
      />

      <SendsSection
        busId={busId}
        sends={bus.sends ?? NO_SENDS}
        returns={withScene ? returns : undefined}
        sceneTracks={sceneTracks}
        disabled={disabled}
        engine={engine}
        apply={apply}
      />
    </>
  );
}
